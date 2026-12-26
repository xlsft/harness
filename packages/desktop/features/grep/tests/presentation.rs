use harness_grep::TOOLS;
use harness_wire::harness::{
    agent::v1::{ToolCallFinished, ToolCallStarted},
    llm::v1::{ContentBlock, TextBlock, content_block::Block},
};
use harness_workspace::{Card, Context, Icon, Registry, ToolCall};

fn present(input: &str, finish: &ToolCallFinished) -> Card {
    present_tool("Grep", input, finish)
}

fn present_tool(name: &str, input: &str, finish: &ToolCallFinished) -> Card {
    let start = ToolCallStarted {
        tool_use_id: "search".into(),
        name: name.into(),
        input_json: input.into(),
        summary: "Search files".into(),
    };
    Registry::new(&[TOOLS]).unwrap().present(
        ToolCall {
            started: Some(&start),
            finished: Some(finish),
            ..Default::default()
        },
        Context::default(),
    )
}

fn finished(result: &str, text: &str) -> ToolCallFinished {
    ToolCallFinished {
        tool_use_id: "search".into(),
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
fn sidecar_content_groups_only_consecutive_matches_and_preserves_pagination() {
    let result = finished(
        r#"{"mode":"content","numLines":4,"total":7,"truncated":true}"#,
        "a.ts:2:a.ba.b axb\na.ts:3:  a.b\nC:\\b.ts:10:x:y\na.ts:5:a.b\n\n[Showing results with pagination = limit: 4, offset: 0]",
    );
    let card = present(
        r#"{"pattern":"a.b","path":"src","output_mode":"content","head_limit":4}"#,
        &result,
    );
    assert_eq!(card.id, "files.grep");
    assert_eq!(card.title, r#"Grep "a.b" in src"#);
    assert_eq!(card.group.as_deref(), Some("files.grep"));
    assert!(card.actions.is_empty());
    assert_eq!(
        card.body.as_deref(),
        Some(
            "a.ts\n  2  a.ba.b axb\n  3    a.b\nC:\\b.ts\n  10  x:y\na.ts\n  5  a.b\n\n[Showing results with pagination = limit: 4, offset: 0]"
        )
    );
}

#[test]
fn context_and_unnumbered_source_remain_visible() {
    let result = r#"{"mode":"content","numLines":3,"total":3,"truncated":false}"#;
    let text = "b.txt-1-nothing\nb.txt:2:HELLO again\nb.txt-3-end";
    let card = present(
        r#"{"pattern":"HELLO","output_mode":"content","-C":1}"#,
        &finished(result, text),
    );
    assert_eq!(
        card.body.as_deref(),
        Some("b.txt-1-nothing\nb.txt\n  2  HELLO again\nb.txt-3-end")
    );
    let text = "a.ts:1:literal text";
    let card = present(
        r#"{"pattern":"literal","output_mode":"content","-n":false}"#,
        &finished(result, text),
    );
    assert_eq!(card.body.as_deref(), Some(text));
}

#[test]
fn file_and_count_modes_keep_the_agent_summary_and_order() {
    for (result, text) in [
        (
            r#"{"mode":"files_with_matches","numLines":2,"total":2,"truncated":false,"filenames":["b.txt","a.go"]}"#,
            "Found 2 files\nb.txt\na.go",
        ),
        (
            r#"{"mode":"count","numLines":2,"total":2,"truncated":false}"#,
            "a.go:2\nb.txt:1\n\nFound 3 total occurrences across 2 files.",
        ),
    ] {
        let card = present(r#"{"pattern":"hello"}"#, &finished(result, text));
        assert_eq!(card.body.as_deref(), Some(text));
    }
}

#[test]
fn empty_search_and_failed_search_are_distinct() {
    let result = r#"{"mode":"files_with_matches","numLines":0,"total":0,"truncated":false}"#;
    let input = r#"{"pattern":"zzz"}"#;
    assert_eq!(
        present(input, &finished(result, "No files found"))
            .body
            .as_deref(),
        Some("Nothing found")
    );
    let failed = ToolCallFinished {
        is_error: true,
        ..finished(result, "Path does not exist")
    };
    assert_eq!(
        present(input, &failed).body.as_deref(),
        Some("Path does not exist")
    );
    let card = present("{", &finished("{", "raw text"));
    assert_eq!(card.title, "Search files");
    assert_eq!(card.body.as_deref(), Some("raw text"));
}

#[test]
fn structured_history_accepts_filenames_and_clips_long_unicode_results() {
    let input = r#"{"pattern":"界"}"#;
    let result = r#"{"mode":"files_with_matches","filenames":["b.txt","a.go"]}"#;
    let card = present(input, &finished(result, ""));
    assert_eq!(card.body.as_deref(), Some("b.txt\na.go"));
    let empty = finished(r#"{"mode":"files_with_matches","filenames":[]}"#, "");
    assert_eq!(
        present(input, &empty).body.as_deref(),
        Some("Nothing found")
    );
    let result = serde_json::json!({"content":format!("a.rs:42:{}", "界".repeat(25_000))});
    let body = present(input, &finished(&result.to_string(), ""))
        .body
        .unwrap();
    assert!(body.starts_with("a.rs\n  42  界"));
    assert!(body.ends_with('…'));
}

#[test]
fn replay_without_structured_result_preserves_grouping_and_empty_state() {
    let input = r#"{"pattern":"a.b"}"#;
    let card = present(
        input,
        &finished("", "file.ts:2:a.ba.b axb\nfile.ts:3:xa.b\nother:1:axb"),
    );
    assert_eq!(card.icon, Icon::Named("search"));
    assert_eq!(
        card.body.as_deref(),
        Some("file.ts\n  2  a.ba.b axb\n  3  xa.b\nother\n  1  axb")
    );
    assert_eq!(
        present(input, &finished("", "no files found\n"))
            .body
            .as_deref(),
        Some("Nothing found")
    );
}
