use harness_directories::TOOLS;
use harness_wire::harness::{
    agent::v1::{ToolCallFinished, ToolCallStarted},
    llm::v1::{ContentBlock, TextBlock, ToolUseBlock, content_block::Block},
};
use harness_workspace::{Card, Context, Icon, Registry, ToolCall};

fn present(name: &str, input: &str, finish: Option<&ToolCallFinished>) -> Card {
    let start = ToolCallStarted {
        tool_use_id: "entry".into(),
        name: name.into(),
        input_json: input.into(),
        summary: name.into(),
    };
    Registry::new(&[TOOLS]).unwrap().present(
        ToolCall {
            started: Some(&start),
            finished: finish,
            ..Default::default()
        },
        Context {
            can_open_file: true,
            ..Default::default()
        },
    )
}

#[test]
fn path_calls_are_inert_even_when_a_local_provider_exists() {
    for (name, title) in [
        ("RevealPath", "RevealPath src/my file"),
        ("ChangeDirectory", "ChangeDirectory Move to src/my file"),
        ("RequestDirectory", "RequestDirectory Ask for src/my file"),
    ] {
        let card = present(name, r#"{"path":"src/my file"}"#, None);
        assert_eq!(card.title, title);
        assert_eq!(card.icon, Icon::Named("folder"));
        assert!(card.group.is_none());
        assert!(card.actions.is_empty());
    }
}

#[test]
fn editor_displays_only_a_positive_line_and_preserves_drive_letters() {
    for (input, title) in [
        (
            r#"{"path":"C:\\src\\lib.rs","line":37}"#,
            r"OpenInEditor C:\src\lib.rs:37",
        ),
        (r#"{"path":"test.go","line":0}"#, "OpenInEditor test.go"),
        (r#"{"path":"test.go"}"#, "OpenInEditor test.go"),
        (r#"{"line":12}"#, "OpenInEditor"),
        ("{", "OpenInEditor"),
    ] {
        let card = present("OpenInEditor", input, None);
        assert_eq!(card.title, title);
        assert_eq!(card.icon, Icon::File);
        assert!(card.actions.is_empty());
    }
}

#[test]
fn listing_and_glob_share_search_group_and_keep_failure_details() {
    let mut finish = ToolCallFinished {
        tool_use_id: "entry".into(),
        content: vec![ContentBlock {
            block: Some(Block::Text(TextBlock {
                text: "src/lib.rs".into(),
                ..Default::default()
            })),
        }],
        ..Default::default()
    };
    for (name, input, title) in [
        ("LS", r#"{"path":"src"}"#, "LS"),
        (
            "Glob",
            r#"{"pattern":"**/*.rs","path":"src"}"#,
            "Glob **/*.rs",
        ),
    ] {
        let card = present(name, input, Some(&finish));
        assert_eq!(card.title, title);
        assert_eq!(card.group.as_deref(), Some("files.grep"));
        assert!(card.body.is_none());
    }
    finish.summary = "1 entries".into();
    assert_eq!(present("LS", "{}", Some(&finish)).title, "LS · 1 entries");
    finish.is_error = true;
    finish.content[0].block = Some(Block::Text(TextBlock {
        text: "Invalid glob pattern".into(),
        ..Default::default()
    }));
    assert_eq!(
        present("Glob", "{}", Some(&finish)).body.as_deref(),
        Some("Invalid glob pattern")
    );
}

#[test]
fn replay_only_paths_keep_their_display_target_and_never_dispatch_an_editor() {
    let reference = ToolUseBlock {
        id: "replay".into(),
        name: "OpenInEditor".into(),
        input_json: r#"{"path":"src/文档.go","line":5}"#.into(),
    };
    let call = ToolCall {
        reference: Some(&reference),
        ..Default::default()
    };
    let context = Context {
        can_open_file: true,
        ..Default::default()
    };
    let registry = Registry::new(&[TOOLS]).unwrap();
    assert_eq!(
        registry.present(call, context).title,
        "OpenInEditor src/文档.go:5"
    );
    assert!(registry.file_target(call, context).is_none());
    assert_eq!(
        Registry::default().present(call, context).title,
        "OpenInEditor"
    );
}
