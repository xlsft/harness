use harness_sessions::TOOLS;
use harness_wire::harness::agent::v1::{ToolCallFinished, ToolCallStarted};
use harness_workspace::{Card, Context, Icon, Registry, ToolCall};

fn present(name: &str, input: &str, finish: Option<ToolCallFinished>) -> Card {
    let start = ToolCallStarted {
        tool_use_id: "t1".into(),
        name: name.into(),
        input_json: input.into(),
        summary: "Recorded operation".into(),
    };
    Registry::new(&[TOOLS]).unwrap().present(
        ToolCall {
            started: Some(&start),
            finished: finish.as_ref(),
            ..Default::default()
        },
        Context::default(),
    )
}

fn finished(result: &str) -> ToolCallFinished {
    ToolCallFinished {
        tool_use_id: "t1".into(),
        structured_result_json: result.into(),
        ..Default::default()
    }
}

#[test]
fn child_sessions_take_the_returned_title_or_the_input_when_missing() {
    let input = r#"{"title":"Docs","initiation":"user_asked"}"#;
    assert_eq!(
        present("SessionStart", input, None).title,
        "Starting a session: Docs"
    );
    let result = finished(r#"{"session_id":"c1","name":"otter","title":"Review"}"#);
    let card = present("SessionStart", input, Some(result));
    assert_eq!(card.title, "Review · otter");
    assert_eq!(card.icon, Icon::Named("branch"));
    let handoff = finished(r#"{"session_id":"c2","name":"fox"}"#);
    assert_eq!(
        present(
            "SessionHandoff",
            r#"{"title":"Docs","remaining_plan":"Review"}"#,
            Some(handoff)
        )
        .title,
        "Docs · fox"
    );
}

#[test]
fn proposals_without_live_state_never_offer_an_action() {
    let input = r#"{"title":"Docs","initiation":"own_initiative","prompt":"Write them"}"#;
    let card = present(
        "SessionStart",
        input,
        Some(finished(r#"{"proposal_id":"p1"}"#)),
    );
    assert_eq!(card.title, "Docs");
    assert_eq!(card.body.as_deref(), Some("Write them\nNot available here"));
    assert!(card.actions.is_empty());
    let failed = ToolCallFinished {
        is_error: true,
        ..finished("{}")
    };
    let card = present("SessionStart", input, Some(failed));
    assert_eq!(card.title, "Could not propose a session");
    assert!(card.body.is_none());
}

#[test]
fn rows_preserve_result_order_and_do_not_repeat_the_fallback_name() {
    let result = finished(
        r#"{"sessions":[{"id":"a","title":"A","name":"fox","state":"needs_input"},{"id":"b","name":"otter","state":"remote"},{"id":"c"}]}"#,
    );
    let card = present("SessionList", "{}", Some(result));
    assert_eq!(
        card.body.as_deref(),
        Some("A · fox · needs input\notter · remote\nc")
    );
    let empty = present("SessionList", "{}", Some(finished(r#"{"sessions":[]}"#)));
    assert_eq!(empty.body.as_deref(), Some("No sessions"));
    assert!(
        present("SessionList", "{}", Some(finished("not json")))
            .body
            .is_none()
    );
}

#[test]
fn chapter_summary_is_suppressed_on_interruption() {
    let input = r#"{"title":"One","summary":"first"}"#;
    let card = present("MarkChapter", input, None);
    assert_eq!(card.title, "One");
    assert_eq!(card.body.as_deref(), Some("first"));
    let interrupted = ToolCallFinished {
        interrupted: true,
        ..finished("")
    };
    assert!(
        present("MarkChapter", input, Some(interrupted))
            .body
            .is_none()
    );
}

#[test]
fn mode_names_follow_the_shared_selector_and_keep_unknown_values() {
    for (key, label) in [
        ("acceptEdits", "Accept edits"),
        ("accept_edits", "Accept edits"),
        ("dontAsk", "Don't ask"),
        ("dont_ask", "Don't ask"),
        ("future", "future"),
    ] {
        let input = serde_json::json!({"mode": key}).to_string();
        assert_eq!(
            present("SessionSetMode", &input, None).title,
            format!("SessionSetMode Mode: {label}")
        );
    }
}

#[test]
fn target_fields_and_controls_are_scoped_to_known_names() {
    for (name, input, title) in [
        ("SessionSend", r#"{"to":"fox"}"#, "fox"),
        ("SessionArchive", r#"{"id":"s2"}"#, "s2"),
        ("SessionDismiss", r#"{"task_id":"p2"}"#, "p2"),
        ("SessionSetModel", r#"{"model":"fast"}"#, "Model: fast"),
        ("SessionSetEffort", r#"{"effort":"high"}"#, "Effort: high"),
        ("SessionSetTitle", r#"{"title":"Docs"}"#, "Title: Docs"),
    ] {
        assert_eq!(present(name, input, None).title, format!("{name} {title}"));
    }
    assert_eq!(present("SessionOther", "{}", None).id, "workspace.generic");
}

#[test]
fn compact_operations_keep_failure_diagnostics() {
    use harness_wire::harness::llm::v1::{ContentBlock, TextBlock, content_block::Block};
    for error in [false, true] {
        let output = if error {
            "Delivery failed"
        } else {
            "Delivered"
        };
        let result = ToolCallFinished {
            is_error: error,
            content: vec![ContentBlock {
                block: Some(Block::Text(TextBlock {
                    text: output.into(),
                    ..Default::default()
                })),
            }],
            ..finished("")
        };
        let card = present(
            "SessionSend",
            r#"{"to":"fox","message":"Hello"}"#,
            Some(result),
        );
        assert_eq!(card.body.as_deref(), error.then_some(output));
    }
}

#[test]
fn context_tools_keep_the_wire_name_and_the_original_summary() {
    for name in ["SessionSearch", "SessionRead", "SessionContext"] {
        let card = present(name, "{}", None);
        assert_eq!(card.title, format!("{name} Recorded operation"));
    }
}
