use harness_edit::TOOLS;
use harness_wire::harness::{
    agent::v1::{ToolCallFinished, ToolCallStarted},
    llm::v1::{ContentBlock, TextBlock, content_block::Block},
};
use harness_workspace::{Card, Context, Icon, Registry, ToolCall};

const PATCH: &str = r#"{"originalFile":"private","structuredPatch":[
    {"oldStart":1,"oldLines":2,"newStart":1,"newLines":2,"lines":[" context","-before","+after"]},
    {"oldStart":11,"oldLines":0,"newStart":11,"newLines":1,"lines":["+added"]}
]}"#;

fn present(patch: &str, is_error: bool, interrupted: bool) -> Card {
    let started = ToolCallStarted {
        name: "Edit".into(),
        input_json: r#"{"file_path":"example.ts"}"#.into(),
        ..Default::default()
    };
    let finished = ToolCallFinished {
        structured_result_json: patch.into(),
        content: vec![ContentBlock {
            block: Some(Block::Text(TextBlock {
                text: "plain output".into(),
                ..Default::default()
            })),
        }],
        is_error,
        interrupted,
        ..Default::default()
    };
    let call = ToolCall {
        started: Some(&started),
        finished: Some(&finished),
        ..Default::default()
    };
    Registry::new(&[TOOLS])
        .unwrap()
        .present(call, Context::default())
}

#[test]
fn shows_only_the_applied_hunks_in_order() {
    let card = present(PATCH, false, false);
    assert_eq!(card.icon, Icon::Diff);
    assert_eq!(card.title, "Edit example.ts");
    assert_eq!(
        card.body.as_deref(),
        Some("@@ -1,2 +1,2 @@\n context\n-before\n+after\n@@ -11,0 +11,1 @@\n+added\n")
    );
    assert!(card.actions.is_empty());
}

#[test]
fn falls_back_to_plain_output_for_unsuccessful_or_malformed_results() {
    for card in [
        present(PATCH, true, false),
        present(PATCH, false, true),
        present("{", false, false),
        present(r#"{"structuredPatch":[]}"#, false, false),
        present(&PATCH.replace("+added", "-removed"), false, false),
        present(&PATCH.replace("+added", "invalid"), false, false),
        present(&PATCH.replace("+added", r"+added\n-deleted"), false, false),
    ] {
        assert_eq!(card.body.as_deref(), Some("plain output"));
    }
}

#[test]
fn edit_title_uses_valid_paths_and_falls_back_to_the_tool_name() {
    let registry = Registry::new(&[TOOLS]).unwrap();
    for (input, expected) in [
        (
            r#"{"file_path":"src/name with spaces.rs"}"#,
            "Edit src/name with spaces.rs",
        ),
        (r#"{"file_path":"   "}"#, "Edit"),
        (r#"{"file_path":"src/a\u0000.rs"}"#, "Edit"),
        (r#"{"file_path":4}"#, "Edit"),
    ] {
        let started = ToolCallStarted {
            name: "Edit".into(),
            input_json: input.into(),
            ..Default::default()
        };
        let call = ToolCall {
            started: Some(&started),
            ..Default::default()
        };
        assert_eq!(registry.present(call, Context::default()).title, expected);
    }
}
