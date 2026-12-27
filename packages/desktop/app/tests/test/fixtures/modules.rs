use harness_wire::harness::{
    agent::v1::{
        PermissionRequest, SessionEvent, SubscribeResponse, ToolCallFinished, ToolCallStarted,
        TurnStarted, session_event::Event,
    },
    llm::v1::{ContentBlock, TextBlock, content_block::Block},
};

fn start(id: &str, name: &str, input: &str) -> Event {
    Event::ToolCallStarted(ToolCallStarted {
        tool_use_id: id.into(),
        name: name.into(),
        input_json: input.into(),
        summary: name.into(),
    })
}

fn finish(id: &str, text: &str, result: &str) -> Event {
    Event::ToolCallFinished(ToolCallFinished {
        tool_use_id: id.into(),
        content: vec![ContentBlock {
            block: Some(Block::Text(TextBlock {
                text: text.into(),
                ..Default::default()
            })),
        }],
        structured_result_json: result.into(),
        ..Default::default()
    })
}

pub fn trace() -> impl Iterator<Item = SubscribeResponse> {
    [
        Event::TurnStarted(TurnStarted {
            user_message_uuid: "u1".into(),
            model: "m".into(),
        }),
        start("t1", "Read", r#"{"file_path":"src/a","offset":1}"#),
        finish("t1", "before", "{}"),
        start("t2", "Edit", r#"{"file_path":"src/a","old_string":"before","new_string":"after"}"#),
        finish("t2", "Updated src/a", r#"{"structuredPatch":[{"oldStart":1,"oldLines":1,"newStart":1,"newLines":1,"lines":["-before","+after"]}]}"#),
        start("t3", "Bash", r#"{"command":"cat src/a"}"#),
        finish("t3", "after", r#"{"stdout":"after"}"#),
        start("t4", "Grep", r#"{"pattern":"after"}"#),
        finish("t4", "src/a:1:after", "{}"),
        start("t5", "ExternalScan", "{}"),
        finish("t5", "scan complete", "{}"),
        start("t6", "mcp__example__inspect", "{}"),
        Event::PermissionRequest(PermissionRequest {
            request_id: "p1".into(),
            tool_use_id: "t6".into(),
            tool_name: "mcp__example__inspect".into(),
            input_json: "{}".into(),
            ..Default::default()
        }),
    ]
    .into_iter()
    .enumerate()
    .map(|(index, event)| SubscribeResponse {
        event: Some(SessionEvent {
            seq: index as i64 + 1,
            session_id: "s1".into(),
            timestamp: "2026-11-03T12:00:00Z".into(),
            event: Some(event),
        }),
        ..Default::default()
    })
}
