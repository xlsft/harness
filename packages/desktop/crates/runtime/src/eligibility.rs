use harness_actions::Command;
use harness_session::Session;
use harness_wire::harness::{
    agent::v1::{PermissionMode, SendUserMessageRequest, SessionFeature, session_event::Event},
    llm::v1::{Effort, content_block::Block},
};
use harness_workspace::{Command as Action, Context, Registry};

/// Composer and feature submissions share session and content validation.
pub(super) fn can_send(session: &Session, request: &SendUserMessageRequest) -> bool {
    session.writable()
        && session.info().is_some_and(|info| !info.archived)
        && !request.uuid.is_empty()
        && request.session_id == session.id()
        && !request.content.is_empty()
        && request.content.iter().all(|content| match &content.block {
            Some(Block::Text(text)) => !text.text.trim().is_empty(),
            Some(Block::Image(image)) => !image.data.is_empty(),
            Some(Block::Document(document)) => !document.data.is_empty(),
            _ => false,
        })
}

/// Revalidate a window command against the active session immediately before dispatch.
pub(super) fn eligible(session: &Session, command: &Command, registry: &Registry) -> bool {
    if !session.writable() {
        return false;
    }
    let Some(info) = session.info() else {
        return false;
    };
    let id = session.id();
    let harness = matches!(info.engine.as_str(), "" | "harness");
    let supports =
        |feature: SessionFeature| !info.unsupported_features().any(|item| item == feature);
    match command {
        Command::Send(request) => can_send(session, request),
        Command::SetModel(request) => {
            request.session_id == id
                && !request.model.trim().is_empty()
                && (request.engine.is_empty() || request.engine == info.engine || (harness && request.engine == "harness"))
                && if harness {
                    supports(SessionFeature::ModelCatalog)
                } else {
                    info.acp.as_ref().is_some_and(|acp| acp.models.iter().any(|model| model.id == request.model))
                }
        }
        Command::SetEffort(request) => {
            request.session_id == id
                && supports(SessionFeature::Effort)
                && if harness {
                    request.level_id.is_empty() && request.effort() != Effort::Unspecified
                } else {
                    info.acp.as_ref().is_some_and(|acp| acp.efforts.iter().any(|level| level.id == request.level_id))
                }
        }
        Command::SetPermissionMode(request) => {
            request.session_id == id && harness && request.mode() != PermissionMode::Unspecified
                && (request.mode() != PermissionMode::Auto || supports(SessionFeature::Classifier))
        }
        Command::SetAcpMode(request) => {
            request.session_id == id && !info.remote &&
                info.acp.as_ref().is_some_and(|acp| acp.modes.iter().any(|mode| mode.id == request.mode_id))
        }
        Command::Interrupt(session_id) => session_id == id && session.turn_running(),
        Command::Background { session_id, tool_use_id } => {
            session_id == id && session.tool(tool_use_id).is_some_and(|call| {
                registry.allows(
                    call,
                    Context {
                        remote: info.remote,
                        interruptible: session.turn_running(),
                        can_open_file: false,
                    },
                    Action::BackgroundToolCall,
                )
            })
        }
        Command::Withdraw(request) => {
            request.session_id == id && session.queued().iter().any(|message| message.uuid == request.uuid)
        }
        Command::Permission(request) => {
            request.session_id == id && session.pending_permissions().any(|permission| permission.request_id == request.request_id)
        }
        Command::Plan(request) => {
            request.session_id == id && session.pending().any(|frame| {
                matches!(&frame.event, Some(Event::PlanProposed(plan)) if plan.request_id == request.request_id)
            })
        }
        Command::Question(request) => {
            request.session_id == id && session.pending().any(|frame| {
                matches!(&frame.event, Some(Event::Question(question)) if question.request_id == request.request_id)
            })
        }
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_session::Apply;
    use harness_wire::harness::agent::v1::*;
    use harness_workspace::{Action as Declaration, Icon, Matcher, ToolPresentation};

    fn connected() -> Session {
        let mut session = Session::new("selected");
        assert_eq!(
            session.apply(SubscribeResponse {
                session: Some(SessionInfo {
                    id: session.id().into(),
                    status: SessionStatus::Idle.into(),
                    ..Default::default()
                }),
                log_id: "log".into(),
                event: None,
            }),
            Apply::Control
        );
        session
    }

    fn publish(session: &mut Session, event: Event) {
        let frame = SessionEvent {
            session_id: session.id().into(),
            seq: session.events().len() as i64 + 1,
            event: Some(event),
            ..Default::default()
        };
        assert_eq!(
            session.apply(SubscribeResponse {
                event: Some(frame),
                ..Default::default()
            }),
            Apply::Applied
        );
    }

    #[test]
    fn only_live_selected_sessions_accept_nonempty_prompts() {
        let registry = Registry::default();
        use harness_wire::harness::{
            agent::v1::SendUserMessageRequest,
            llm::v1::{ContentBlock, TextBlock},
        };
        let send = |id: &str, text: &str| {
            Command::Send(SendUserMessageRequest {
                uuid: "prompt".to_owned(),
                session_id: id.into(),
                content: vec![ContentBlock {
                    block: Some(Block::Text(TextBlock {
                        text: text.into(),
                        ..Default::default()
                    })),
                }],
                ..Default::default()
            })
        };
        let mut session = connected();
        let prompt = send("selected", "hello");
        assert!(eligible(&session, &prompt, &registry));
        assert!(!eligible(&session, &send("old", "hello"), &registry));
        assert!(!eligible(&session, &send("selected", " \n"), &registry));
        assert!(!eligible(&session, &Command::Retry, &registry));
        session.subscribe();
        assert!(!eligible(&session, &prompt, &registry));
        let mut remote = Session::new("selected");
        publish(
            &mut remote,
            Event::SessionUpdated(Box::new(SessionInfo {
                id: "selected".into(),
                remote: true,
                ..Default::default()
            })),
        );
        assert!(remote.caught_up());
        assert!(!eligible(&remote, &prompt, &registry));
    }

    #[test]
    fn choices_are_scoped_to_the_active_engine_and_capabilities() {
        let mut session = connected();
        let registry = Registry::default();
        let model = Command::SetModel(SetModelRequest {
            session_id: "selected".into(),
            model: "example".into(),
            engine: "harness".into(),
        });
        let effort = Command::SetEffort(SetEffortRequest {
            session_id: "selected".into(),
            effort: Effort::High.into(),
            ..Default::default()
        });
        let mode = Command::SetPermissionMode(SetPermissionModeRequest {
            session_id: "selected".into(),
            mode: PermissionMode::Plan.into(),
        });
        let acp_mode = Command::SetAcpMode(SetAcpModeRequest {
            session_id: "selected".into(),
            mode_id: "review".into(),
        });
        for command in [&model, &effort, &mode] {
            assert!(eligible(&session, command, &registry));
        }
        assert!(!eligible(&session, &acp_mode, &registry));
        publish(
            &mut session,
            Event::SessionUpdated(Box::new(SessionInfo {
                id: "selected".into(),
                engine: "acp:other".into(),
                unsupported_features: vec![SessionFeature::Effort.into()],
                acp: Some(AcpSessionState {
                    modes: vec![AcpMode {
                        id: "review".into(),
                        ..Default::default()
                    }],
                    ..Default::default()
                }),
                ..Default::default()
            })),
        );
        assert!(eligible(&session, &acp_mode, &registry));
        for command in [&model, &effort, &mode] {
            assert!(!eligible(&session, command, &registry));
        }
        session.subscribe();
        assert!(!eligible(&session, &acp_mode, &registry));
    }

    #[test]
    fn permission_replies_expire_when_another_client_answers() {
        let mut session = connected();
        let registry = Registry::default();
        let reply = |id: &str, request_id: &str| {
            Command::Permission(RespondToPermissionRequest {
                session_id: id.into(),
                request_id: request_id.into(),
                decision: respond_to_permission_request::Decision::Allow.into(),
                ..Default::default()
            })
        };
        let allow = reply("selected", "p");
        assert!(!eligible(&session, &allow, &registry));
        publish(
            &mut session,
            Event::PermissionRequest(PermissionRequest {
                request_id: "p".into(),
                ..Default::default()
            }),
        );
        assert!(eligible(&session, &allow, &registry));
        assert!(!eligible(&session, &reply("old", "p"), &registry));
        assert!(!eligible(&session, &reply("selected", "stale"), &registry));
        publish(
            &mut session,
            Event::PermissionResolved(PermissionResolved {
                request_id: "p".into(),
                resolved_by: "relay:web".into(),
                ..Default::default()
            }),
        );
        assert!(!eligible(&session, &allow, &registry));
    }

    #[test]
    fn plan_and_question_replies_match_the_pending_request_kind() {
        let mut session = connected();
        let registry = Registry::default();
        let question = Command::Question(AnswerQuestionRequest {
            session_id: session.id().into(),
            request_id: "request".into(),
            outcome: QuestionOutcome::Skipped.into(),
            ..Default::default()
        });
        let plan = Command::Plan(RespondToPlanRequest {
            session_id: session.id().into(),
            request_id: "request".into(),
            decision: respond_to_plan_request::Decision::ApproveManual.into(),
            ..Default::default()
        });
        publish(
            &mut session,
            Event::Question(Question {
                request_id: "request".into(),
                ..Default::default()
            }),
        );
        assert!(eligible(&session, &question, &registry));
        assert!(!eligible(&session, &plan, &registry));
        publish(
            &mut session,
            Event::QuestionResolved(QuestionResolved {
                request_id: "request".into(),
                ..Default::default()
            }),
        );
        publish(
            &mut session,
            Event::PlanProposed(PlanProposed {
                request_id: "request".into(),
                ..Default::default()
            }),
        );
        assert!(!eligible(&session, &question, &registry));
        assert!(eligible(&session, &plan, &registry));
        publish(&mut session, Event::TurnFinished(Default::default()));
        assert!(!eligible(&session, &plan, &registry));
    }

    #[test]
    fn interrupt_and_withdraw_follow_turn_and_queue_independently() {
        let mut session = connected();
        let registry = Registry::default();
        let interrupt = Command::Interrupt(session.id().into());
        let withdraw = Command::Withdraw(RemoveQueuedMessageRequest {
            session_id: session.id().into(),
            uuid: "queued".into(),
        });
        assert!(!eligible(&session, &interrupt, &registry));
        publish(&mut session, Event::TurnStarted(Default::default()));
        publish(
            &mut session,
            Event::QueueChanged(QueueChanged {
                queued: vec![UserMessage {
                    uuid: "queued".into(),
                    ..Default::default()
                }],
            }),
        );
        assert!(eligible(&session, &interrupt, &registry));
        assert!(eligible(&session, &withdraw, &registry));
        publish(&mut session, Event::QueueChanged(Default::default()));
        assert!(!eligible(&session, &withdraw, &registry));
        assert!(eligible(&session, &interrupt, &registry));
        publish(&mut session, Event::TurnFinished(Default::default()));
        assert!(!eligible(&session, &interrupt, &registry));
    }

    #[test]
    fn background_actions_require_a_current_contribution_and_running_call() {
        const TOOLS: &[ToolPresentation] = &[ToolPresentation {
            id: "test.task",
            matches: Matcher::Exact("Task"),
            icon: Icon::Tool,
            title: |_| None,
            warning: None,
            patch: None,
            net_patch: None,
            group: |_| None,
            body: |_| None,
            actions: &[Declaration::new(
                Action::BackgroundToolCall,
                |call, context| context.interruptible && !context.remote && call.finished.is_none(),
            )],
        }];
        let registry = Registry::new(&[TOOLS]).unwrap();
        let mut session = connected();
        let background = Command::Background {
            session_id: session.id().into(),
            tool_use_id: "call".into(),
        };
        publish(&mut session, Event::TurnStarted(Default::default()));
        assert!(!eligible(&session, &background, &registry));
        publish(
            &mut session,
            Event::ToolCallStarted(ToolCallStarted {
                name: "Task".into(),
                tool_use_id: "call".into(),
                ..Default::default()
            }),
        );
        assert!(!eligible(&session, &background, &Registry::default()));
        assert!(eligible(&session, &background, &registry));
        publish(
            &mut session,
            Event::ToolCallFinished(ToolCallFinished {
                tool_use_id: "call".into(),
                ..Default::default()
            }),
        );
        assert!(!eligible(&session, &background, &registry));
    }
}
