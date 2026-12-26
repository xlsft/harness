use harness_bash::TOOLS;
use harness_wire::harness::{
    agent::v1::{ToolCallFinished, ToolCallStarted},
    llm::v1::{ContentBlock, TextBlock, content_block::Block},
};
use harness_workspace::{Card, Context, Icon, Registry, ToolCall};

fn present(name: &str, input: &str, result: &str) -> Card {
    let start = ToolCallStarted {
        tool_use_id: "t1".into(),
        name: name.into(),
        input_json: input.into(),
        summary: "Agent summary".into(),
    };
    let finish = ToolCallFinished {
        tool_use_id: "t1".into(),
        duration_ms: 2100,
        structured_result_json: result.into(),
        content: vec![ContentBlock {
            block: Some(Block::Text(TextBlock {
                text: "Agent output".into(),
                ..Default::default()
            })),
        }],
        ..Default::default()
    };
    let card = Registry::new(&[TOOLS]).unwrap().present(
        ToolCall {
            started: Some(&start),
            finished: (!result.is_empty()).then_some(&finish),
            ..Default::default()
        },
        Context {
            interruptible: true,
            ..Default::default()
        },
    );
    assert!(
        card.actions.is_empty(),
        "{name} must never offer Bash actions"
    );
    card
}

#[test]
fn powershell_preserves_command_and_status_without_foreground_bash_actions() {
    let input = r#"{"command":"Get-Location","description":"Show folder"}"#;
    let running = present("PowerShell", input, "");
    assert_eq!(running.icon, Icon::Terminal);
    assert_eq!(running.title, "PowerShell Get-Location");
    let card = present(
        "PowerShell",
        input,
        r#"{"exitCode":0,"stdout":"C:\\work","stderr":"","sandbox":"outside"}"#,
    );
    assert_eq!(card.title, "PowerShell Get-Location · exit 0 · 2.1s");
    assert_eq!(card.body.as_deref(), Some("C:\\work"));
    assert_eq!(card.warning.as_deref(), Some("Outside the sandbox"));
    let background = present(
        "PowerShell",
        r#"{"command":"sleep 5","run_in_background":true}"#,
        r#"{"backgroundTaskId":"b1","stdout":""}"#,
    );
    assert_eq!(background.title, "PowerShell sleep 5 · background");
    assert_eq!(background.body.as_deref(), Some("Agent output"));
}
