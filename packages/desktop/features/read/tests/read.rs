use harness_read::TOOLS;
use harness_wire::harness::{
    agent::v1::{ToolCallFinished, ToolCallStarted},
    llm::v1::ToolUseBlock,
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
