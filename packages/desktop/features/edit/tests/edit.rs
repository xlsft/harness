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
    card(
        "Edit",
        r#"{"file_path":"example.ts"}"#,
        patch,
        is_error,
        interrupted,
    )
}

fn start(name: &str, input: &str) -> ToolCallStarted {
    ToolCallStarted {
        name: name.into(),
        input_json: input.into(),
        ..Default::default()
    }
}

fn pending(name: &str, input: &str) -> Card {
    let started = start(name, input);
    Registry::new(&[TOOLS]).unwrap().present(
        ToolCall {
            started: Some(&started),
            ..Default::default()
        },
        Context::default(),
    )
}

fn card(name: &str, input: &str, patch: &str, is_error: bool, interrupted: bool) -> Card {
    let started = start(name, input);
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
    for (input, expected) in [
        (
            r#"{"file_path":"src/name with spaces.rs"}"#,
            "Edit src/name with spaces.rs",
        ),
        (r#"{"file_path":"   "}"#, "Edit"),
        (r#"{"file_path":"src/a\u0000.rs"}"#, "Edit"),
        (r#"{"file_path":4}"#, "Edit"),
    ] {
        assert_eq!(pending("Edit", input).title, expected);
    }
}

#[test]
fn file_variants_share_the_same_patch_and_group() {
    let edit = present(PATCH, false, false);
    for (name, title) in [
        ("Write", "Write notes.md"),
        ("DocumentEdit", "Edit notes.md"),
        ("MultiEdit", "Edit notes.md"),
    ] {
        let row = card(name, r#"{"file_path":"notes.md"}"#, PATCH, false, false);
        assert_eq!(row.title, title);
        assert_eq!(row.icon, Icon::Diff);
        assert_eq!(row.body, edit.body);
        assert_eq!(row.group.as_deref(), Some("files.edit"));
    }
}

#[test]
fn notebook_edits_prefer_the_applied_mode_and_cell_over_the_input() {
    let input = r#"{"notebook_path":"notes.ipynb","edit_mode":"insert","cell_index":2}"#;
    let patch = PATCH.replacen(
        '{',
        r#"{"editMode":"delete","cellId":"3f2a","cellIndex":1,"#,
        1,
    );
    let row = card("NotebookEdit", input, &patch, false, false);
    assert_eq!(row.title, "Edit notes.ipynb · delete cell 3f2a");
    assert_eq!(row.body, present(PATCH, false, false).body);
    assert_eq!(row.group.as_deref(), Some("files.edit"));
    for (result, expected) in [
        (r#"{"cellId":"","cellIndex":0}"#, "insert cell 0"),
        ("{}", "insert cell 2"),
    ] {
        assert_eq!(
            card("NotebookEdit", input, result, false, false).title,
            format!("Edit notes.ipynb · {expected}")
        );
    }
    let failed = card("NotebookEdit", input, &patch, true, false);
    assert_eq!(failed.title, "Edit notes.ipynb · insert cell 2");
    assert_eq!(failed.body.as_deref(), Some("plain output"));
}

#[test]
fn execution_uses_the_notebook_path_and_never_joins_edit_groups() {
    let row = card(
        "NotebookRun",
        r#"{"notebook_path":"notes.ipynb"}"#,
        r#"{"type":"notebook_run","filePath":"notes.ipynb","cellsRun":2,"failed":""}"#,
        false,
        false,
    );
    assert_eq!(row.title, "NotebookRun notes.ipynb");
    assert_eq!(row.icon, Icon::Named("play"));
    assert_eq!(row.body.as_deref(), Some("plain output"));
    assert_eq!(row.group, None);
}

#[test]
fn notebook_edits_show_the_requested_cell_when_no_result_is_available() {
    for (input, expected) in [
        (
            r#"{"notebook_path":"notes.ipynb","cell_id":"a42"}"#,
            "Edit notes.ipynb · replace cell a42",
        ),
        (
            r#"{"notebook_path":"notes.ipynb","edit_mode":"insert"}"#,
            "Edit notes.ipynb · insert cell",
        ),
        (r#"{"file_path":"other.py"}"#, "NotebookEdit"),
        (r#"{"notebook_path":"\u0000notes.ipynb"}"#, "NotebookEdit"),
    ] {
        let row = pending("NotebookEdit", input);
        assert_eq!(row.title, expected);
        assert!(row.body.is_none());
    }
}

#[test]
fn review_gets_the_complete_patch_even_when_the_inline_preview_is_clipped() {
    let registry = Registry::new(&[TOOLS]).unwrap();
    let started = start("Write", r#"{"file_path":"relative.txt"}"#);
    let added = format!("+{}", "a".repeat(18000));
    let mut finished = ToolCallFinished {
        structured_result_json: serde_json::json!({
            "originalFile":null,
            "filePath":"/project/relative.txt",
            "structuredPatch":[{"oldStart":0,"oldLines":0,"newStart":1,"newLines":1,"lines":[added]}]
        }).to_string(),
        ..Default::default()
    };
    let call = ToolCall {
        started: Some(&started),
        finished: Some(&finished),
        ..Default::default()
    };
    let patch = registry.file_diff(call).unwrap();
    assert_eq!(patch.path, "/project/relative.txt");
    assert_eq!(
        patch.status(),
        harness_wire::harness::agent::v1::FileDiffStatus::Added
    );
    assert_eq!(patch.additions, 1);
    assert_eq!(patch.deletions, 0);
    assert_eq!(patch.hunks[0].lines, [added]);
    assert!(
        registry
            .present(call, Context::default())
            .body
            .unwrap()
            .ends_with('…')
    );
    finished.interrupted = true;
    assert!(
        registry
            .file_diff(ToolCall {
                started: Some(&started),
                finished: Some(&finished),
                ..Default::default()
            })
            .is_none()
    );
}

#[test]
fn review_uses_notebook_paths_and_excludes_context_from_change_counts() {
    let registry = Registry::new(&[TOOLS]).unwrap();
    let started = start("NotebookEdit", r#"{"notebook_path":"sample.ipynb"}"#);
    let finished = ToolCallFinished {
        structured_result_json: PATCH.into(),
        ..Default::default()
    };
    let file = registry
        .file_diff(ToolCall {
            started: Some(&started),
            finished: Some(&finished),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(file.path, "sample.ipynb");
    assert_eq!((file.additions, file.deletions), (2, 1));
    assert_eq!(file.hunks.len(), 2);
}
