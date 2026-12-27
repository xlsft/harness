use harness_web::TOOLS;
use harness_wire::harness::{
    agent::v1::{ToolCallFinished, ToolCallStarted},
    llm::v1::{ContentBlock, TextBlock, ToolUseBlock, content_block::Block},
};
use harness_workspace::{Card, Context, Icon, Registry, ToolCall};

fn present(name: &str, input: &str, finished: &ToolCallFinished) -> Card {
    Registry::new(&[TOOLS]).unwrap().present(
        ToolCall {
            started: Some(&ToolCallStarted {
                name: name.into(),
                input_json: input.into(),
                summary: "lookup".into(),
                ..Default::default()
            }),
            finished: Some(finished),
            ..Default::default()
        },
        Context::default(),
    )
}

fn output(json: &str, text: &str) -> ToolCallFinished {
    ToolCallFinished {
        structured_result_json: json.into(),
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
fn source_titles_and_hosts_follow_the_search_order() {
    let mut result = output(
        r#"{"results":[
            {"title":"Zinc","url":"https://z.example/docs","snippet":"text"},
            {"title":"Silver","url":"http://a.example:8080/?q=x"},
            {"title":"Local","url":"file:///invalid"},
            {"url":"https://docs.example/items"}
        ]}"#,
        "Web search results",
    );
    result.summary = "Found 3 result(s)".into();
    let card = present("WebSearch", r#"{"query":"metals"}"#, &result);
    assert_eq!(card.id, "web.search");
    assert_eq!(card.icon, Icon::Named("web-search"));
    assert_eq!(card.title, r#"WebSearch "metals" · Found 3 result(s)"#);
    assert_eq!(
        card.body.as_deref(),
        Some("Zinc · z.example\nSilver · a.example:8080\ndocs.example")
    );
    assert!(card.actions.is_empty());
}

#[test]
fn a_fetched_answer_groups_with_the_search_but_not_knowledge() {
    let result = output(r#"{"result":"  answer\nwith citations  "}"#, "raw");
    let fetch = present("WebFetch", r#"{"url":"https://example.org"}"#, &result);
    assert_eq!(fetch.title, "WebFetch https://example.org");
    assert_eq!(fetch.body.as_deref(), Some("answer\nwith citations"));
    assert!(fetch.group.is_some());
    assert_eq!(fetch.group, present("WebSearch", "{}", &result).group);
    let knowledge = present("KnowledgeSearch", r#"{"query":"rust"}"#, &result);
    assert_eq!(knowledge.title, r#"KnowledgeSearch "rust""#);
    assert_eq!(knowledge.icon, Icon::Named("page"));
    assert!(knowledge.group.is_none());
    assert_eq!(knowledge.body.as_deref(), Some("raw"));
}

#[test]
fn knowledge_read_accepts_both_listing_and_document_requests() {
    let result = output("", "passage");
    for (input, expected) in [
        ("{}", "KnowledgeRead documents"),
        (r#"{"document_id":"doc-42"}"#, "KnowledgeRead doc-42"),
    ] {
        let card = present("KnowledgeRead", input, &result);
        assert_eq!(card.title, expected);
        assert_eq!(card.body.as_deref(), Some("passage"));
    }
}

#[test]
fn empty_invalid_failed_and_interrupted_results_keep_the_sidecar_message() {
    for result in [
        output(r#"{"results":[]}"#, "No matches"),
        output("{", "Invalid result"),
        output(r#"{"result":" "}"#, "Plain answer"),
        ToolCallFinished {
            is_error: true,
            ..output(r#"{"result":"stale"}"#, "Offline")
        },
        ToolCallFinished {
            interrupted: true,
            ..output(r#"{"result":"stale"}"#, "Cancelled")
        },
    ] {
        let card = present("WebSearch", "{", &result);
        assert_eq!(card.title, r#"WebSearch "lookup""#);
        assert_eq!(
            card.body,
            harness_workspace::content(ToolCall {
                finished: Some(&result),
                ..Default::default()
            })
        );
    }
}

#[test]
fn replay_uses_the_original_query_until_the_agent_starts_the_call() {
    let reference = ToolUseBlock {
        name: "WebSearch".into(),
        input_json: r#"{"query":"画像"}"#.into(),
        ..Default::default()
    };
    let call = ToolCall {
        reference: Some(&reference),
        ..Default::default()
    };
    let card = Registry::new(&[TOOLS])
        .unwrap()
        .present(call, Context::default());
    assert_eq!(card.title, r#"WebSearch "画像""#);
    assert!(card.body.is_none());
    let fallback = Registry::default().present(call, Context::default());
    assert_eq!(fallback.title, "WebSearch");
    assert!(fallback.group.is_none());
}
