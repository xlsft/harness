use harness_browser::TOOLS;
use harness_wire::harness::{agent::v1::ToolCallStarted, llm::v1::ToolUseBlock};
use harness_workspace::{Card, Context, Icon, Registry, ToolCall};

fn replay(name: &str, input: &str) -> Card {
    let reference = ToolUseBlock {
        name: name.into(),
        input_json: input.into(),
        ..Default::default()
    };
    Registry::new(&[TOOLS]).unwrap().present(
        ToolCall {
            reference: Some(&reference),
            ..Default::default()
        },
        Context::default(),
    )
}

#[test]
fn navigation_preserves_target_precedence_and_groups_only_browser_steps() {
    for (name, input, target) in [
        (
            "BrowserNavigate",
            r#"{"url":"https://example.org","action":"back"}"#,
            "https://example.org",
        ),
        ("BrowserNavigate", r#"{"action":"back"}"#, "back"),
        ("BrowserClick", r#"{"ref":"ref_4"}"#, "ref_4"),
        ("BrowserScroll", r#"{"direction":"down"}"#, "down"),
        (
            "BrowserType",
            r#"{"ref":"ref_3","text":"private"}"#,
            "ref_3",
        ),
        ("BrowserKey", r#"{"keys":"Enter"}"#, "Enter"),
        (
            "BrowserEval",
            r#"{"expression":"document.title\nnext()"}"#,
            "document.title",
        ),
    ] {
        let card = replay(name, input);
        assert_eq!(card.title, format!("{name} {target}"));
        assert_eq!(card.icon, Icon::Named("globe"));
        assert_eq!(card.group.as_deref(), Some("browser.steps"));
        assert!(card.actions.is_empty());
    }
    for name in [
        "BrowserSnapshot",
        "BrowserScreenshot",
        "BrowserTabs",
        "BrowserConsole",
        "BrowserNetwork",
        "BrowserWait",
    ] {
        assert_eq!(replay(name, "{}").group.as_deref(), Some("browser.steps"));
    }
    assert_eq!(replay("BrowserRecord", "{}").group, None);
}

#[test]
fn preview_distinguishes_opening_a_page_from_managing_a_server() {
    for (name, input, target, icon) in [
        (
            "PreviewStart",
            r#"{"name":"docs","url":"https://example.org"}"#,
            "docs",
            Icon::Named("globe"),
        ),
        (
            "PreviewStart",
            r#"{"url":"https://example.org"}"#,
            "https://example.org",
            Icon::Named("globe"),
        ),
        (
            "PreviewStop",
            r#"{"server_id":"srv_1"}"#,
            "srv_1",
            Icon::Terminal,
        ),
        (
            "PreviewLogs",
            r#"{"server_id":"srv_2"}"#,
            "srv_2",
            Icon::Terminal,
        ),
    ] {
        let card = replay(name, input);
        assert_eq!(card.title, format!("{name} {target}"));
        assert_eq!(card.icon, icon);
        assert_eq!(card.group, None);
    }
    assert_eq!(replay("PreviewList", "{}").icon, Icon::Terminal);
    assert_eq!(replay("PreviewFuture", "{}").id, "workspace.generic");
}

#[test]
fn incomplete_input_retains_the_start_summary() {
    let registry = Registry::new(&[TOOLS]).unwrap();
    for input in ["{", "{}", r#"{"ref":null,"text":"private"}"#] {
        let started = ToolCallStarted {
            name: "BrowserType".into(),
            input_json: input.into(),
            summary: "Fill form".into(),
            ..Default::default()
        };
        let call = ToolCall {
            started: Some(&started),
            ..Default::default()
        };
        assert_eq!(
            registry.present(call, Context::default()).title,
            "BrowserType Fill form"
        );
    }
}
