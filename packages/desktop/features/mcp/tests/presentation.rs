use harness_mcp::TOOLS;
use harness_wire::harness::{
    agent::v1::{ToolCallFinished, ToolCallStarted},
    llm::v1::{ContentBlock, TextBlock, ToolUseBlock, content_block::Block},
};
use harness_workspace::{Context, Matcher, Registry, ToolCall, ToolPresentation};

#[test]
fn server_and_tool_preserve_single_and_nested_underscores_on_replay() {
    let registry = Registry::new(&[TOOLS]).unwrap();
    for (name, title) in [
        (
            "mcp__my_file_server__list_files",
            "my_file_server · list_files",
        ),
        ("mcp__my-server__nested__read", "my-server · nested__read"),
        ("mcp__system___lookup", "system · _lookup"),
    ] {
        let reference = ToolUseBlock {
            name: name.into(),
            ..Default::default()
        };
        let call = ToolCall {
            reference: Some(&reference),
            ..Default::default()
        };
        assert_eq!(registry.present(call, Context::default()).title, title);
    }
}

#[test]
fn malformed_names_preserve_the_generic_summary() {
    let registry = Registry::new(&[TOOLS]).unwrap();
    for name in [
        "mcp__",
        "mcp____read",
        "mcp___server__read",
        "mcp__files",
        "mcp__files__",
        "mcp__files__read\nmore",
    ] {
        let started = ToolCallStarted {
            name: name.into(),
            summary: "Agent summary".into(),
            ..Default::default()
        };
        let call = ToolCall {
            started: Some(&started),
            ..Default::default()
        };
        assert_eq!(
            registry.present(call, Context::default()).title,
            "Agent summary"
        );
    }
}

#[test]
fn generic_content_stays_bounded_and_cannot_offer_actions() {
    let started = ToolCallStarted {
        name: "mcp__files__read".into(),
        input_json: r#"{"private":"input"}"#.into(),
        ..Default::default()
    };
    let finished = ToolCallFinished {
        structured_result_json: r#"{"private":"result"}"#.into(),
        content: vec![ContentBlock {
            block: Some(Block::Text(TextBlock {
                text: "result".repeat(4000),
                ..Default::default()
            })),
        }],
        ..Default::default()
    };
    let call = ToolCall {
        started: Some(&started),
        finished: Some(&finished),
        ..Default::default()
    };
    let context = Context {
        interruptible: true,
        can_open_file: true,
        remote: false,
    };
    let card = Registry::new(&[TOOLS]).unwrap().present(call, context);
    assert_eq!(card.title, "files · read");
    assert_eq!(card.body, Registry::default().present(call, context).body);
    assert!(card.body.unwrap().ends_with('…'));
    assert!(card.actions.is_empty());
}

#[test]
fn dedicated_tools_override_the_family_in_both_registration_orders() {
    const DEDICATED: &[ToolPresentation] = &[ToolPresentation {
        id: "test.dedicated",
        matches: Matcher::Exact("mcp__files__read"),
        title: |_| Some("Custom".into()),
        ..TOOLS[0]
    }];
    let started = ToolCallStarted {
        name: "mcp__files__read".into(),
        ..Default::default()
    };
    let call = ToolCall {
        started: Some(&started),
        ..Default::default()
    };
    for modules in [[TOOLS, DEDICATED], [DEDICATED, TOOLS]] {
        let registry = Registry::new(&modules).unwrap();
        assert_eq!(registry.present(call, Context::default()).title, "Custom");
    }
}
