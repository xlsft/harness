use harness_read::TOOLS;
use harness_wire::harness::{
    agent::v1::{ToolCallFinished, ToolCallStarted},
    llm::v1::{ContentBlock, TextBlock, ToolUseBlock, content_block::Block},
};
use harness_workspace::{Command, Context, FileTarget, Icon, Registry, ToolCall};

const EDITOR: Context = Context {
    can_open_file: true,
    remote: false,
    interruptible: false,
};

#[test]
fn only_a_completed_local_read_can_offer_a_file_target() {
    let registry = Registry::new(&[TOOLS]).unwrap();
    let started = ToolCallStarted {
        name: "Read".into(),
        input_json: r#"{"file_path":"/work/a.rs","offset":23}"#.into(),
        summary: "Read a.rs".into(),
        ..Default::default()
    };
    let finished = ToolCallFinished {
        summary: "Read 3 lines".into(),
        ..Default::default()
    };
    let mut call = ToolCall {
        started: Some(&started),
        ..Default::default()
    };
    assert_eq!(registry.file_target(call, EDITOR), None);
    call.finished = Some(&finished);
    let card = registry.present(call, EDITOR);
    assert_eq!(card.icon, Icon::File);
    assert_eq!(card.title, "Read a.rs · 3 lines");
    assert_eq!(card.actions, [Command::OpenFile]);
    assert_eq!(
        registry.file_target(call, EDITOR),
        Some(FileTarget {
            path: "/work/a.rs".into(),
            line: Some(23),
        })
    );
    for context in [
        Context::default(),
        Context {
            remote: true,
            ..EDITOR
        },
    ] {
        assert_eq!(registry.file_target(call, context), None);
        assert!(!registry.allows(call, context, Command::OpenFile));
    }
    for result in [
        ToolCallFinished {
            is_error: true,
            ..Default::default()
        },
        ToolCallFinished {
            interrupted: true,
            ..Default::default()
        },
    ] {
        let call = ToolCall {
            finished: Some(&result),
            ..call
        };
        assert_eq!(registry.file_target(call, EDITOR), None);
    }
}

#[test]
fn replay_uses_reference_input_without_coercing_paths_or_wrapping_offsets() {
    let registry = Registry::new(&[TOOLS]).unwrap();
    let finished = ToolCallFinished::default();
    for (input, expected) in [
        (r#"{"file_path":"a.rs","offset":4294967297}"#, Some("a.rs")),
        (r#"{"file_path":"a.rs","offset":0}"#, Some("a.rs")),
        (r#"{"file_path":"a.rs\n"}"#, None),
        (r#"{"file_path":0}"#, None),
        ("{}", None),
        ("{", None),
    ] {
        let reference = ToolUseBlock {
            name: "Read".into(),
            input_json: input.into(),
            ..Default::default()
        };
        let call = ToolCall {
            reference: Some(&reference),
            finished: Some(&finished),
            ..Default::default()
        };
        assert_eq!(
            registry.file_target(call, EDITOR),
            expected.map(|path| FileTarget {
                path: path.into(),
                line: None,
            })
        );
    }
}

#[test]
fn oversized_read_input_neither_changes_the_title_nor_exposes_a_destination() {
    let registry = Registry::new(&[TOOLS]).unwrap();
    let started = ToolCallStarted {
        name: "Read".into(),
        input_json: format!(
            r#"{{"file_path":"a.rs","padding":"{}"}}"#,
            "a".repeat(1024 * 1024)
        ),
        ..Default::default()
    };
    let finished = ToolCallFinished::default();
    let call = ToolCall {
        started: Some(&started),
        finished: Some(&finished),
        ..Default::default()
    };
    assert_eq!(registry.present(call, EDITOR).title, "Read");
    assert_eq!(registry.file_target(call, EDITOR), None);
}

#[test]
fn document_reads_share_single_file_group_and_navigation() {
    let registry = Registry::new(&[TOOLS]).unwrap();
    let started = ToolCallStarted {
        name: "DocumentRead".into(),
        input_json: r#"{"file_path":"notes/report.pdf","operation":"structure"}"#.into(),
        summary: "Inspect report".into(),
        ..Default::default()
    };
    let finished = ToolCallFinished {
        summary: "4 pages".into(),
        ..Default::default()
    };
    let call = ToolCall {
        started: Some(&started),
        finished: Some(&finished),
        ..Default::default()
    };
    let card = registry.present(call, EDITOR);
    assert_eq!(card.icon, Icon::File);
    assert_eq!(card.group.as_deref(), Some("files.read"));
    assert_eq!(card.title, "DocumentRead notes/report.pdf · 4 pages");
    assert_eq!(
        registry.file_target(call, EDITOR),
        Some(FileTarget {
            path: "notes/report.pdf".into(),
            line: None,
        })
    );
}

#[test]
fn multi_read_preserves_replay_order_and_partial_failure_without_a_single_target() {
    let registry = Registry::new(&[TOOLS]).unwrap();
    let reference = ToolUseBlock {
        name: "MultiRead".into(),
        input_json: r#"{"file_paths":["b.rs","missing.rs","a.rs"],"file_path":"unexpected.rs"}"#
            .into(),
        ..Default::default()
    };
    let finished = ToolCallFinished {
        summary: "Read 2 files (1 failed)".into(),
        ..Default::default()
    };
    let call = ToolCall {
        reference: Some(&reference),
        finished: Some(&finished),
        ..Default::default()
    };
    let card = registry.present(call, EDITOR);
    assert_eq!(card.icon, Icon::File);
    assert_eq!(
        card.title,
        "MultiRead b.rs, missing.rs, a.rs · Read 2 files (1 failed)"
    );
    assert_eq!(card.group, None);
    assert!(card.actions.is_empty());
    assert_eq!(registry.file_target(call, EDITOR), None);
}

#[test]
fn malformed_batches_keep_the_agent_summary() {
    let registry = Registry::new(&[TOOLS]).unwrap();
    for input in [
        r#"{"file_paths":["a",null]}"#,
        r#"{"file_paths":[]}"#,
        r#"{"file_paths":"a"}"#,
        "{",
    ] {
        let started = ToolCallStarted {
            name: "MultiRead".into(),
            input_json: input.into(),
            summary: "Inspect source files".into(),
            ..Default::default()
        };
        let call = ToolCall {
            started: Some(&started),
            ..Default::default()
        };
        assert_eq!(
            registry.present(call, EDITOR).title,
            "MultiRead Inspect source files"
        );
    }
}

#[test]
fn read_prefers_a_structured_line_count_only_on_success() {
    let registry = Registry::new(&[TOOLS]).unwrap();
    let started = ToolCallStarted {
        name: "Read".into(),
        summary: "Read a.rs".into(),
        ..Default::default()
    };
    for (is_error, expected) in [(false, "Read a.rs · 12 lines"), (true, "Read a.rs")] {
        let finished = ToolCallFinished {
            structured_result_json: r#"{"file":{"numLines":12}}"#.into(),
            content: vec![ContentBlock {
                block: Some(Block::Text(TextBlock {
                    text: if is_error {
                        "read failed".into()
                    } else {
                        "line\n".repeat(12)
                    },
                    ..Default::default()
                })),
            }],
            is_error,
            ..Default::default()
        };
        let call = ToolCall {
            started: Some(&started),
            finished: Some(&finished),
            ..Default::default()
        };
        let card = registry.present(call, EDITOR);
        assert_eq!(card.title, expected);
        assert_eq!(card.body.as_deref(), is_error.then_some("read failed"));
    }
}
