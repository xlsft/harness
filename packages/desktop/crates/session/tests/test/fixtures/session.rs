//! Sanitized traces from legacy/web/test/{streamRecovery,reducer,backgroundTool}.test.ts.

use harness_wire::harness::{
    agent::v1::{
        AssistantDelta, AssistantMessage, BackgroundReason, PermissionRequest, PermissionResolved,
        SessionEvent, SessionInfo, SessionStatus, SubscribeResponse, ToolBackground,
        ToolCallFinished, ToolCallStarted, TurnFinished, TurnStarted, UserMessage,
        assistant_delta::Delta, respond_to_permission_request::Decision, session_event::Event,
        turn_finished::Result as TurnResult,
    },
    llm::v1::{ContentBlock, StopReason, TextBlock, ToolUseBlock, content_block::Block},
};

pub const SESSION: &str = "s1";

fn text(value: &str) -> ContentBlock {
    ContentBlock {
        block: Some(Block::Text(TextBlock {
            text: value.into(),
            ..Default::default()
        })),
    }
}

fn info(status: SessionStatus) -> SessionInfo {
    SessionInfo {
        id: SESSION.into(),
        model: "m".into(),
        status: status.into(),
        ..Default::default()
    }
}

pub fn control(log_id: &str, status: Option<SessionStatus>) -> SubscribeResponse {
    SubscribeResponse {
        log_id: log_id.into(),
        session: status.map(info),
        event: None,
    }
}

fn frame(seq: i64, event: Event) -> SubscribeResponse {
    SubscribeResponse {
        event: Some(SessionEvent {
            seq,
            session_id: SESSION.into(),
            timestamp: "2026-11-03T12:00:00Z".into(),
            event: Some(event),
        }),
        ..Default::default()
    }
}

fn turn() -> Event {
    Event::TurnStarted(TurnStarted {
        user_message_uuid: "u1".into(),
        model: "m".into(),
    })
}

pub fn running() -> [SubscribeResponse; 7] {
    [
        control("log_a", None),
        frame(
            1,
            Event::UserMessage(UserMessage {
                uuid: "u1".into(),
                content: vec![text("run echo hello")],
                ..Default::default()
            }),
        ),
        frame(2, turn()),
        frame(
            3,
            Event::ToolCallStarted(ToolCallStarted {
                tool_use_id: "t1".into(),
                name: "Bash".into(),
                input_json: r#"{"command":"echo hello"}"#.into(),
                summary: "Bash echo hello".into(),
            }),
        ),
        frame(
            4,
            Event::ToolCallFinished(ToolCallFinished {
                tool_use_id: "t1".into(),
                content: vec![text("hello")],
                ..Default::default()
            }),
        ),
        control("log_a", Some(SessionStatus::Working)),
        frame(
            4,
            Event::AssistantDelta(AssistantDelta {
                message_id: "m2".into(),
                delta: Some(Delta::Text("Command completed".into())),
                ..Default::default()
            }),
        ),
    ]
}

pub fn resumed() -> [SubscribeResponse; 4] {
    [
        control("log_a", None),
        frame(
            5,
            Event::AssistantMessage(AssistantMessage {
                message_id: "m2".into(),
                model: "m".into(),
                content: vec![text("Command completed with output hello.")],
                stop_reason: StopReason::EndTurn.into(),
                ..Default::default()
            }),
        ),
        frame(
            6,
            Event::TurnFinished(TurnFinished {
                result: TurnResult::Success.into(),
                num_turns: 1,
                ..Default::default()
            }),
        ),
        control("log_a", Some(SessionStatus::Idle)),
    ]
}

pub fn permission() -> [SubscribeResponse; 4] {
    [
        control("log_a", None),
        frame(1, turn()),
        frame(
            2,
            Event::PermissionRequest(PermissionRequest {
                request_id: "r1".into(),
                tool_use_id: "t1".into(),
                tool_name: "Bash".into(),
                input_json: r#"{"command":"pnpm test"}"#.into(),
                suggested_rules: vec!["Bash(pnpm test)".into()],
                reason: "run tests".into(),
                ..Default::default()
            }),
        ),
        control("log_a", Some(SessionStatus::NeedsInput)),
    ]
}

pub fn resolved() -> SubscribeResponse {
    frame(
        3,
        Event::PermissionResolved(PermissionResolved {
            request_id: "r1".into(),
            decision: Decision::AllowAlways.into(),
            resolved_by: "relay:web".into(),
        }),
    )
}

pub fn bash(index: i64, reason: Option<BackgroundReason>) -> [SubscribeResponse; 3] {
    let seq = index * 3 + 1;
    let id = format!("t{index}");
    let input = r#"{"command":"pnpm dev"}"#;
    let background = reason.map(|reason| ToolBackground {
        task_id: format!("b{index}"),
        reason: reason.into(),
    });
    let summary = match &background {
        Some(task) => format!("Moved to background task {}", task.task_id),
        None => "Exit code 0".into(),
    };
    [
        frame(
            seq,
            Event::AssistantMessage(AssistantMessage {
                message_id: format!("m-{id}"),
                model: "m".into(),
                content: vec![ContentBlock {
                    block: Some(Block::ToolUse(ToolUseBlock {
                        id: id.clone(),
                        name: "Bash".into(),
                        input_json: input.into(),
                    })),
                }],
                stop_reason: StopReason::ToolUse.into(),
                ..Default::default()
            }),
        ),
        frame(
            seq + 1,
            Event::ToolCallStarted(ToolCallStarted {
                tool_use_id: id.clone(),
                name: "Bash".into(),
                input_json: input.into(),
                summary: "pnpm dev".into(),
            }),
        ),
        frame(
            seq + 2,
            Event::ToolCallFinished(ToolCallFinished {
                tool_use_id: id,
                content: vec![text(&summary)],
                summary,
                background,
                ..Default::default()
            }),
        ),
    ]
}

pub fn goal(
    seq: i64,
    state: Option<harness_wire::harness::agent::v1::GoalState>,
) -> SubscribeResponse {
    use harness_wire::harness::agent::v1::{Goal, GoalUpdated};
    frame(
        seq,
        Event::GoalUpdated(GoalUpdated {
            goal: state.map(|state| Goal {
                condition: "All checks pass".into(),
                state: state.into(),
                ..Default::default()
            }),
        }),
    )
}
