use super::*;
use harness_wire::harness::agent::v1::{
    AssistantDelta, PlanProposed, PlanResolved, Question, QuestionResolved, QueueChanged,
    SessionStatus, SubagentInfo, SubagentState, SubagentUpdated, TaskFinished, TaskStarted,
    ToolCallStarted, ToolTitle,
};

fn frame(seq: i64, event: Event) -> SessionEvent {
    SessionEvent {
        session_id: "s".into(),
        seq,
        event: Some(event),
        ..Default::default()
    }
}

#[test]
fn check_results_follow_the_current_attempt_log() {
    let mut session = Session::new("s");
    for seq in 1..=2 {
        let check = AttemptCheck {
            output: seq.to_string(),
            ..Default::default()
        };
        session.record(frame(seq, Event::AttemptChecked(check.clone())));
        assert_eq!(session.attempt_check(), Some(&check));
    }
    session.apply(SubscribeResponse {
        log_id: "new".into(),
        ..Default::default()
    });
    assert!(session.attempt_check().is_none());
}

#[test]
fn repeated_deltas_are_live_but_a_missing_durable_event_requires_replay() {
    let mut session = Session::new("s");
    let turn = frame(1, Event::TurnStarted(Default::default()));
    assert_eq!(session.record(turn.clone()), Apply::Applied);
    assert_eq!(session.record(turn), Apply::Duplicate);
    let delta = frame(1, Event::AssistantDelta(AssistantDelta::default()));
    assert_eq!(session.record(delta.clone()), Apply::Applied);
    assert_eq!(session.record(delta), Apply::Applied);
    assert_eq!(session.events().len(), 3);
    let future_delta = frame(2, Event::AssistantDelta(AssistantDelta::default()));
    assert_eq!(session.record(future_delta), Apply::ReplayRequired);
    assert_eq!(session.subscribe().after_seq, 1);
    let end = frame(3, Event::TurnFinished(Default::default()));
    assert_eq!(session.record(end.clone()), Apply::ReplayRequired);
    assert!(session.turn_running());
    assert_eq!(session.subscribe().after_seq, 1);
    session.record(frame(2, Event::AssistantMessage(Default::default())));
    assert_eq!(session.record(end), Apply::Applied);
    assert!(!session.turn_running());
}

#[test]
fn a_title_cannot_create_a_phantom_call_or_reorder_invocations() {
    let mut session = Session::new("s");
    let title = |text: &str| {
        Event::ToolTitle(ToolTitle {
            tool_use_id: "b".into(),
            title: text.into(),
        })
    };
    let start = |id: &str| {
        Event::ToolCallStarted(ToolCallStarted {
            tool_use_id: id.into(),
            ..Default::default()
        })
    };
    session.record(frame(1, title("before")));
    assert!(session.tool("b").is_none());
    assert_eq!(session.tools().count(), 0);
    session.record(frame(2, start("a")));
    session.record(frame(3, start("b")));
    assert_eq!(session.tool("b").unwrap().title.unwrap().title, "before");
    session.record(frame(4, title("after")));
    session.record(frame(5, title("")));
    assert_eq!(
        session.tools().next().unwrap().started.unwrap().tool_use_id,
        "a"
    );
    assert_eq!(session.tool("b").unwrap().title.unwrap().title, "after");
}

#[test]
fn settling_a_turn_preserves_only_non_blocking_questions() {
    let mut session = Session::new("s");
    session.record(frame(
        1,
        Event::Question(Question {
            request_id: "q".into(),
            non_blocking: true,
            ..Default::default()
        }),
    ));
    session.record(frame(
        2,
        Event::PlanProposed(PlanProposed {
            request_id: "p".into(),
            ..Default::default()
        }),
    ));
    session.record(frame(
        3,
        Event::PlanResolved(PlanResolved {
            request_id: "p".into(),
            ..Default::default()
        }),
    ));
    assert_eq!(session.pending().count(), 1);
    session.record(frame(4, Event::PermissionRequest(Default::default())));
    session.record(frame(5, Event::TurnFinished(Default::default())));
    assert_eq!(session.pending_permissions().count(), 0);
    assert_eq!(session.pending().count(), 1);
    session.record(frame(
        6,
        Event::QuestionResolved(QuestionResolved {
            request_id: "q".into(),
            ..Default::default()
        }),
    ));
    assert_eq!(session.pending().count(), 0);
}

#[test]
fn queue_updates_replace_all_messages_and_held_messages_survive_turns() {
    let mut session = Session::new("s");
    session.record(frame(
        1,
        Event::QueueChanged(QueueChanged {
            queued: vec![UserMessage {
                uuid: "queued".into(),
                held: true,
                ..Default::default()
            }],
        }),
    ));
    session.record(frame(2, Event::TurnFinished(Default::default())));
    assert_eq!(session.queued()[0].uuid, "queued");
    session.record(frame(3, Event::QueueChanged(Default::default())));
    assert!(session.queued().is_empty());
}

#[test]
fn relay_presence_keeps_the_cursor_and_foreign_frames_are_ignored() {
    let mut session = Session::new("s");
    let mut other = frame(1, Event::TurnStarted(Default::default()));
    other.session_id = "another".into();
    assert_eq!(session.record(other), Apply::Duplicate);
    assert!(!session.turn_running());
    session.record(frame(1, Event::TurnStarted(Default::default())));
    session.record(frame(
        0,
        Event::SessionUpdated(Box::new(SessionInfo {
            id: "s".into(),
            remote: true,
            device_online: Some(false),
            ..Default::default()
        })),
    ));
    assert!(session.caught_up());
    assert_eq!(session.info().unwrap().device_online, Some(false));
    assert_eq!(session.subscribe().after_seq, 1);
    assert!(!session.caught_up());
}

#[test]
fn remote_commands_require_live_control_after_every_reconnect() {
    let mut session = Session::new("s");
    let presence = |online: bool| {
        frame(
            0,
            Event::SessionUpdated(Box::new(SessionInfo {
                id: "s".into(),
                remote: true,
                device_online: Some(online),
                remote_controllable: online,
                ..Default::default()
            })),
        )
    };
    assert!(!session.writable());
    session.record(presence(false));
    assert!(!session.writable());
    session.record(presence(true));
    assert!(session.writable());
    session.subscribe();
    assert!(!session.writable());
    session.record(presence(true));
    assert!(session.writable());
    session.record(frame(1, Event::SessionEnded(Default::default())));
    assert!(!session.writable());
}

fn subagent(state: SubagentState) -> Event {
    Event::SubagentUpdated(SubagentUpdated {
        agent: Some(SubagentInfo {
            id: "worker".into(),
            state: state.into(),
            ..Default::default()
        }),
    })
}

#[test]
fn quit_guard_tracks_background_tasks_and_queued_agents_after_the_turn() {
    let mut session = Session::new("s");
    assert!(!session.has_active_work());
    session.record(frame(1, Event::TurnStarted(Default::default())));
    assert!(session.has_active_work());
    session.record(frame(
        2,
        Event::TaskStarted(TaskStarted {
            task_id: "task".into(),
            ..Default::default()
        }),
    ));
    session.record(frame(3, Event::TurnFinished(Default::default())));
    assert!(session.has_active_work());
    session.record(frame(4, subagent(SubagentState::Queued)));
    session.record(frame(
        5,
        Event::TaskFinished(TaskFinished {
            task_id: "task".into(),
            ..Default::default()
        }),
    ));
    assert!(session.has_active_work());
    session.record(frame(6, subagent(SubagentState::Running)));
    session.subscribe();
    assert!(session.has_active_work());
    session.record(frame(7, subagent(SubagentState::Finished)));
    assert!(!session.has_active_work());
    session.record(frame(8, subagent(SubagentState::Running)));
    assert!(session.has_active_work());
    session.record(frame(9, Event::SessionEnded(Default::default())));
    assert!(!session.has_active_work());
}

#[test]
fn quit_guard_ignores_replaced_logs_and_remote_work() {
    let mut session = Session::new("s");
    session.record(frame(1, subagent(SubagentState::Queued)));
    assert!(session.has_active_work());
    assert_eq!(
        session.apply(SubscribeResponse {
            log_id: "new".into(),
            ..Default::default()
        }),
        Apply::ReplayRequired
    );
    assert!(!session.has_active_work());

    let mut remote = Session::new("s");
    remote.record(frame(
        0,
        Event::SessionUpdated(Box::new(SessionInfo {
            id: "s".into(),
            remote: true,
            remote_controllable: true,
            status: SessionStatus::Working.into(),
            ..Default::default()
        })),
    ));
    remote.record(frame(1, subagent(SubagentState::Running)));
    assert!(remote.turn_running());
    assert!(!remote.has_active_work());
}

#[test]
fn revisions_track_only_accepted_invalidations_in_the_current_log() {
    let mut session = Session::new("s");
    session.record(frame(1, Event::TurnStarted(Default::default())));
    assert_eq!(session.mcp_revision(), 0);
    let changed = |seq| frame(seq, Event::McpListChanged(Default::default()));
    session.record(changed(1));
    session.record(changed(1));
    assert_eq!(session.record(changed(2)), Apply::ReplayRequired);
    assert_eq!(session.device_revision(), 0);
    session.record(frame(1, Event::DeviceSettingsChanged(Default::default())));
    assert_eq!(session.device_revision(), 1);
    assert_eq!(session.mcp_revision(), 2);
    assert_eq!(session.subscribe().after_seq, 1);
    session.apply(SubscribeResponse {
        log_id: "replacement".into(),
        ..Default::default()
    });
    assert_eq!(session.mcp_revision(), 0);
    assert_eq!(session.device_revision(), 0);
}

#[test]
fn recent_tool_events_keep_their_own_timestamps_and_reset_with_the_log() {
    let mut session = Session::new("s");
    let mut device = frame(
        1,
        Event::SimulatorActivity(SimulatorActivity {
            udid: "phone".into(),
            action: "Tap".into(),
        }),
    );
    device.timestamp = "2025-02-01T00:00:00Z".into();
    session.record(device);
    let mut command = frame(
        2,
        Event::SlashCommandResult(SlashCommandResult {
            uuid: "one".into(),
            ..Default::default()
        }),
    );
    command.timestamp = "2025-02-01T00:00:01Z".into();
    session.record(command);
    let (activity, at) = session.simulator_activity().unwrap();
    assert_eq!(
        (activity.action.as_str(), at),
        ("Tap", "2025-02-01T00:00:00Z")
    );
    session.record(frame(
        3,
        Event::SimulatorActivity(SimulatorActivity {
            udid: "phone".into(),
            action: String::new(),
        }),
    ));
    assert!(session.simulator_activity().unwrap().0.action.is_empty());
    let (result, at) = session.latest_slash().unwrap();
    assert_eq!((result.uuid.as_str(), at), ("one", "2025-02-01T00:00:01Z"));
    session.apply(SubscribeResponse {
        log_id: "new".into(),
        ..Default::default()
    });
    assert!(session.latest_slash().is_none());
    assert!(session.simulator_activity().is_none());
}
