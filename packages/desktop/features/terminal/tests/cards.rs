use harness_terminal::TOOLS;
use harness_wire::harness::{
    agent::v1::{ToolCallFinished, ToolCallStarted},
    llm::v1::{ContentBlock, TextBlock, ToolUseBlock, content_block::Block},
};
use harness_workspace::{Command, Context, Icon, Registry, ToolCall};

#[test]
fn command_survives_replay_before_the_start_event() {
    let reference = ToolUseBlock {
        name: "TerminalRun".into(),
        input_json: r#"{"command":"cargo test","title":"Tests"}"#.into(),
        ..Default::default()
    };
    let call = ToolCall {
        reference: Some(&reference),
        ..Default::default()
    };
    let card = Registry::new(&[TOOLS])
        .unwrap()
        .present(call, Context::default());
    assert_eq!(card.title, "TerminalRun cargo test");
    assert_eq!(card.icon, Icon::Terminal);
    assert!(card.actions.is_empty());
}

#[test]
fn terminal_read_preserves_start_label_and_plain_output_without_shell_actions() {
    let registry = Registry::new(&[TOOLS]).unwrap();
    let finished = ToolCallFinished {
        summary: "Read 1 lines of Tests".into(),
        structured_result_json: r#"{"tab_id":"t1","command":"cargo test"}"#.into(),
        content: vec![ContentBlock {
            block: Some(Block::Text(TextBlock {
                text: "line one".into(),
                ..Default::default()
            })),
        }],
        ..Default::default()
    };
    let started = ToolCallStarted {
        name: "TerminalRead".into(),
        input_json: r#"{"tab_id":"t1"}"#.into(),
        summary: "Tests".into(),
        ..Default::default()
    };
    let call = ToolCall {
        started: Some(&started),
        finished: Some(&finished),
        ..Default::default()
    };
    let card = registry.present(
        call,
        Context {
            interruptible: true,
            can_open_file: true,
            remote: false,
        },
    );
    assert_eq!(card.icon, Icon::Terminal);
    assert_eq!(card.title, "TerminalRead Tests");
    assert_eq!(card.body.as_deref(), Some("line one"));
    assert!(card.actions.is_empty());
}

#[test]
fn malformed_commands_fall_back_to_the_start_summary() {
    let registry = Registry::new(&[TOOLS]).unwrap();
    for input in ["{", r#"{"command":false}"#, r#"{"command":"  "}"#] {
        let started = ToolCallStarted {
            name: "TerminalRun".into(),
            input_json: input.into(),
            summary: "Run tests".into(),
            ..Default::default()
        };
        let call = ToolCall {
            started: Some(&started),
            ..Default::default()
        };
        assert_eq!(
            registry.present(call, Context::default()).title,
            "TerminalRun Run tests"
        );
    }
}

#[test]
fn running_tabs_only_offer_stop_in_an_interruptible_turn() {
    let registry = Registry::new(&[TOOLS]).unwrap();
    for name in [
        "TerminalList",
        "TerminalOpen",
        "TerminalRead",
        "TerminalRun",
        "TerminalStop",
    ] {
        let started = ToolCallStarted {
            name: name.into(),
            tool_use_id: "c1".into(),
            ..Default::default()
        };
        let call = ToolCall {
            started: Some(&started),
            ..Default::default()
        };
        assert!(
            registry
                .present(call, Context::default())
                .actions
                .is_empty()
        );
        let active = Context {
            interruptible: true,
            ..Default::default()
        };
        assert_eq!(
            registry.present(call, active).actions,
            [Command::InterruptTurn]
        );
    }
}
