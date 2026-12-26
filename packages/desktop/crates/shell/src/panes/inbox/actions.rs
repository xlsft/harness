use gpui::{Context, PromptButton, PromptLevel, Window};
use harness_actions::Service;
use harness_locales::tt;
use harness_wire::harness::agent::v1::{
    AnswerQuestionRequest, ControlProjectRunRequest, InboxItem, InterruptRequest,
    MarkInboxReadRequest, QuestionAnswer, QuestionOutcome, RespondToPermissionRequest,
    RespondToPlanRequest, control_project_run_request::Action, inbox_request::Kind,
    respond_to_permission_request::Decision as Permission,
    respond_to_plan_request::Decision as Plan,
};

use super::Inbox;

#[derive(Clone, PartialEq, Eq, Hash)]
pub(super) enum Lock {
    Read(String),
    Stop(String),
    Reply(String, String),
}

#[derive(Clone)]
pub(super) enum Write {
    Mark(MarkInboxReadRequest),
    Stop(InterruptRequest),
    Permission(RespondToPermissionRequest),
    Answer(AnswerQuestionRequest),
    Plan(RespondToPlanRequest),
    Resume(ControlProjectRunRequest),
}

impl Write {
    pub(super) fn mark(item: &InboxItem) -> Self {
        Self::Mark(MarkInboxReadRequest {
            session_ids: vec![item.session_id.clone()],
            read: item.unread,
        })
    }

    pub(super) fn stop(item: &InboxItem) -> Option<Self> {
        if !item.open
            || (!item.working && item.requests.is_empty())
            || (item.remote && item.project_run.is_some())
        {
            return None;
        }
        Some(Self::Stop(InterruptRequest {
            session_id: item.session_id.clone(),
        }))
    }

    pub(super) fn replies(item: &InboxItem) -> Vec<(String, Self)> {
        let Some(request) = item.requests.first() else {
            return Vec::new();
        };
        let session_id = &item.session_id;
        let request_id = &request.request_id;
        if item.remote && item.project_run.is_some() {
            return Vec::new();
        }
        if request.kind() == Kind::ProjectRun {
            let Some(run) = &item.project_run else {
                return Vec::new();
            };
            return vec![(
                tt("inbox.action.resumeHelpers").into(),
                Self::Resume(ControlProjectRunRequest {
                    id: run.id.clone(),
                    action: Action::Resume as i32,
                    ..Default::default()
                }),
            )];
        }
        if !item.open || request_id.is_empty() {
            return Vec::new();
        }
        match request.kind() {
            Kind::Permission => {
                let permission = |decision: Permission, rule: String| {
                    Self::Permission(RespondToPermissionRequest {
                        session_id: session_id.clone(),
                        request_id: request_id.clone(),
                        decision: decision as i32,
                        rule,
                        ..Default::default()
                    })
                };
                let mut choices = vec![(
                    tt("permissions.action.allow").into(),
                    permission(Permission::Allow, String::new()),
                )];
                if !request.one_time_only
                    && let Some(rule) = request
                        .suggested_rules
                        .first()
                        .filter(|rule| !rule.is_empty())
                {
                    choices.push((
                        tt("permissions.action.allowAlways").into(),
                        permission(Permission::AllowAlways, rule.clone()),
                    ));
                }
                choices.push((
                    tt("permissions.action.deny").into(),
                    permission(Permission::Deny, String::new()),
                ));
                choices
            }
            Kind::Plan => vec![(
                tt("plans.action.approve").into(),
                Self::Plan(RespondToPlanRequest {
                    session_id: session_id.clone(),
                    request_id: request_id.clone(),
                    decision: Plan::ApproveManual as i32,
                    ..Default::default()
                }),
            )],
            Kind::Question => {
                let [question] = request.questions.as_slice() else {
                    return Vec::new();
                };
                if question.multi_select {
                    return Vec::new();
                }
                question
                    .options
                    .iter()
                    .map(|option| {
                        (
                            option.clone(),
                            Self::Answer(AnswerQuestionRequest {
                                session_id: session_id.clone(),
                                request_id: request_id.clone(),
                                answers: vec![QuestionAnswer {
                                    selected: vec![option.clone()],
                                    ..Default::default()
                                }],
                                outcome: QuestionOutcome::Answered as i32,
                                ..Default::default()
                            }),
                        )
                    })
                    .collect()
            }
            _ => Vec::new(),
        }
    }

    pub(super) fn lock(&self, item: &InboxItem) -> Lock {
        match self {
            Self::Mark(_) => Lock::Read(item.session_id.clone()),
            Self::Stop(_) => Lock::Stop(item.session_id.clone()),
            _ => Lock::Reply(item.session_id.clone(), item.requests[0].request_id.clone()),
        }
    }

    fn confirmation(&self) -> Option<(&'static str, &str, &'static str)> {
        match self {
            Self::Stop(request) => Some((
                tt("tasks.stop.confirm"),
                &request.session_id,
                tt("common.action.stop"),
            )),
            Self::Permission(request) if request.decision() == Permission::AllowAlways => Some((
                tt("permissions.action.allowAlways"),
                &request.rule,
                tt("permissions.action.allowAlways"),
            )),
            Self::Plan(request) => Some((
                tt("plans.action.approve"),
                &request.session_id,
                tt("plans.action.approve"),
            )),
            Self::Resume(request) => Some((
                tt("inbox.action.resumeHelpers"),
                &request.id,
                tt("inbox.action.resumeHelpers"),
            )),
            _ => None,
        }
    }

    async fn submit(self, service: Service) -> Result<bool, String> {
        match self {
            Self::Mark(request) => {
                service.mark_inbox_read(request).await?;
            }
            Self::Stop(request) => {
                service.interrupt(request).await?;
            }
            Self::Permission(request) => {
                service.respond_to_permission(request).await?;
            }
            Self::Answer(request) => {
                service.answer_question(request).await?;
            }
            Self::Plan(request) => {
                service.respond_to_plan(request).await?;
            }
            Self::Resume(request) => {
                service.control_project_run(request).await?;
            }
        }
        Ok(true)
    }
}

impl Inbox {
    pub(super) fn busy(&self, key: &Lock) -> bool {
        self.writes
            .get(key)
            .is_some_and(|slot| slot.loading() || slot.data() == Some(&true))
    }

    pub(super) fn write(
        &mut self,
        key: Lock,
        write: Write,
        open: bool,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if self.busy(&key) {
            return;
        }
        let prompt = write.confirmation().map(|(title, detail, accept)| {
            window.prompt(
                PromptLevel::Warning,
                title,
                Some(detail),
                &[
                    PromptButton::cancel(tt("common.action.cancel")),
                    PromptButton::new(accept),
                ],
                cx,
            )
        });
        let service = self.ctx.service.clone();
        let slot = key.clone();
        self.writes.entry(key.clone()).or_default().load_then(
            cx,
            move |this| this.writes.entry(slot).or_default(),
            async move {
                if let Some(prompt) = prompt
                    && !matches!(prompt.await, Ok(1))
                {
                    return Ok(false);
                }
                write.submit(service).await
            },
            move |this, cx| {
                if this.writes[&key].data() != Some(&true) {
                    this.writes.remove(&key);
                    return;
                }
                this.refresh(cx);
                if open && let Lock::Read(session_id) = key {
                    this.ctx.open_session(&session_id, cx);
                }
            },
        );
    }
}
