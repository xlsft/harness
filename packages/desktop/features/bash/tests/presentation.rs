use harness_bash::TOOLS;
use harness_wire::harness::{
    agent::v1::{BackgroundReason, ToolBackground, ToolCallFinished, ToolCallStarted, ToolTitle},
    llm::v1::{ContentBlock, TextBlock, ToolUseBlock, content_block::Block},
};
use harness_workspace::{Command, Context, Icon, Registry, ToolCall};

fn started() -> ToolCallStarted {
    ToolCallStarted {
        tool_use_id: "call".into(),
        name: "Bash".into(),
        input_json: r#"{"command":"first\nsecond","description":"Check files"}"#.into(),
        summary: "Check files".into(),
    }
}

fn finished(result: &str, text: &str) -> ToolCallFinished {
    ToolCallFinished {
        tool_use_id: "call".into(),
        structured_result_json: result.into(),
        content: vec![ContentBlock {
            block: Some(Block::Text(TextBlock {
                text: text.into(),
                ..Default::default()
            })),
        }],
        ..Default::default()
    }
}

#[test]
fn actions_require_a_live_call_and_current_session_capabilities() {
    let registry = Registry::new(&[TOOLS]).unwrap();
    let start = started();
    let call = ToolCall {
        started: Some(&start),
        ..Default::default()
    };
    let local = Context {
        interruptible: true,
        ..Default::default()
    };
    let card = registry.present(call, local);
    assert_eq!(card.icon, Icon::Terminal);
    assert_eq!(card.title, "Bash Check files");
    assert_eq!(card.group.as_deref(), Some("shell.bash"));
    assert_eq!(card.body.as_deref(), Some("$ first\nsecond"));
    assert_eq!(
        card.actions,
        [Command::BackgroundToolCall, Command::InterruptTurn]
    );

    let remote = Context {
        remote: true,
        ..local
    };
    assert_eq!(
        registry.present(call, remote).actions,
        [Command::InterruptTurn]
    );
    assert!(!registry.allows(call, remote, Command::BackgroundToolCall));
    assert!(!registry.allows(call, Context::default(), Command::InterruptTurn));
    assert!(!registry.allows(call, Context::default(), Command::BackgroundToolCall));

    let end = ToolCallFinished {
        interrupted: true,
        ..finished("{}", "Interrupted")
    };
    let done = ToolCall {
        finished: Some(&end),
        ..call
    };
    assert_eq!(registry.present(done, local).group, card.group);
    for action in card.actions {
        assert!(!registry.allows(done, local, action));
    }
}

#[test]
fn replay_reference_and_late_title_do_not_start_a_command() {
    let reference = ToolUseBlock {
        id: "call".into(),
        name: "Bash".into(),
        input_json: r#"{"command":"pwd"}"#.into(),
    };
    let title = ToolTitle {
        tool_use_id: "call".into(),
        title: "Working directory".into(),
    };
    let registry = Registry::new(&[TOOLS]).unwrap();
    let call = ToolCall {
        reference: Some(&reference),
        ..Default::default()
    };
    assert_eq!(registry.present(call, Context::default()).title, "Bash pwd");
    let card = registry.present(
        ToolCall {
            title: Some(&title),
            ..call
        },
        Context::default(),
    );
    assert_eq!(card.title, "Working directory");
    assert_eq!(card.body.as_deref(), Some("$ pwd"));
    assert!(card.actions.is_empty());
}

#[test]
fn diagnostics_follow_the_streams_once_and_terminal_codes_are_removed() {
    let start = started();
    let end = ToolCallFinished {
        is_error: true,
        ..finished(
            r#"{"stdout":"\u001b[32mgreen\u001b[0m\n","stderr":"failure","cwdNote":"workspace note","sandboxNote":"sandbox details","sandboxDenied":"denied"}"#,
            "\x1b[32mgreen\x1b[0m\nfailure\nExit code 1\nworkspace note\nsandbox details",
        )
    };
    let call = ToolCall {
        started: Some(&start),
        finished: Some(&end),
        ..Default::default()
    };
    let card = Registry::new(&[TOOLS])
        .unwrap()
        .present(call, Context::default());
    assert_eq!(
        card.body.as_deref(),
        Some("$ first\nsecond\ngreen\nfailure\nExit code 1\nworkspace note\ndenied")
    );
}

#[test]
fn background_reasons_preserve_the_task_id_without_repeating_the_agents_note() {
    let registry = Registry::new(&[TOOLS]).unwrap();
    let start = started();
    let mut notes = std::collections::HashSet::new();
    for reason in [
        BackgroundReason::User,
        BackgroundReason::Agent,
        BackgroundReason::QueuedMessage,
        BackgroundReason::Auto,
        BackgroundReason::Unspecified,
    ] {
        for message in ["", "Started job task-7."] {
            let end = ToolCallFinished {
                background: Some(ToolBackground {
                    task_id: "task-7".into(),
                    reason: reason.into(),
                }),
                ..finished(r#"{"stdout":"ready"}"#, message)
            };
            let call = ToolCall {
                started: Some(&start),
                finished: Some(&end),
                ..Default::default()
            };
            let card = registry.present(call, Context::default());
            assert!(card.actions.is_empty());
            let body = card.body.unwrap();
            assert_eq!(body.matches("task-7").count(), 1);
            if message.is_empty() {
                assert!(notes.insert(body));
            } else {
                assert_eq!(body, "$ first\nsecond\nready\nStarted job task-7.");
            }
        }
    }
}

#[test]
fn invalid_json_and_uninstalled_module_leave_plain_text_available() {
    let registry = Registry::new(&[TOOLS]).unwrap();
    let start = ToolCallStarted {
        input_json: "invalid".into(),
        ..started()
    };
    let end = finished("invalid", "plain output");
    let call = ToolCall {
        started: Some(&start),
        finished: Some(&end),
        ..Default::default()
    };
    let fallback = Registry::default().present(call, Context::default());
    assert_eq!(fallback.title, "Check files");
    assert_eq!(fallback.body.as_deref(), Some("plain output"));
    assert!(fallback.group.is_none());
    let card = registry.present(call, Context::default());
    assert_eq!(card.title, fallback.title);
    assert_eq!(card.body, fallback.body);
    let valid = started();
    let call = ToolCall {
        started: Some(&valid),
        ..call
    };
    assert_eq!(
        registry.present(call, Context::default()).body,
        fallback.body
    );
}

#[test]
fn outside_sandbox_warning_survives_inline_output_clipping() {
    let start = started();
    let json = serde_json::json!({"sandbox": "outside", "stdout": "界".repeat(30_000)});
    let end = finished(&json.to_string(), "");
    let call = ToolCall {
        started: Some(&start),
        finished: Some(&end),
        ..Default::default()
    };
    let registry = Registry::new(&[TOOLS]).unwrap();
    let card = registry.present(call, Context::default());
    assert_eq!(card.warning.as_deref(), Some("Outside the sandbox"));
    assert_eq!(registry.warning(call), card.warning);
    let body = card.body.unwrap();
    assert!(body.starts_with("$ first\nsecond\n界"));
    assert!(body.ends_with('…'));
}

#[test]
fn warning_uses_the_result_even_when_the_input_is_unreadable() {
    let registry = Registry::new(&[TOOLS]).unwrap();
    let start = ToolCallStarted {
        input_json: "{".into(),
        ..started()
    };
    let call = ToolCall {
        started: Some(&start),
        ..Default::default()
    };
    assert!(registry.warning(call).is_none());
    for (result, expected) in [
        (r#"{"sandbox":"outside"}"#, Some("Outside the sandbox")),
        (r#"{"sandbox":"inside"}"#, None),
        (
            r#"{"stdout":"outside","nested":{"sandbox":"outside"}}"#,
            None,
        ),
        ("{", None),
    ] {
        let finish = ToolCallFinished {
            is_error: true,
            ..finished(result, "")
        };
        let call = ToolCall {
            finished: Some(&finish),
            ..call
        };
        let card = registry.present(call, Context::default());
        assert!(card.body.is_none());
        assert_eq!(card.warning.as_deref(), expected);
        assert_eq!(registry.warning(call), card.warning);
    }
}
