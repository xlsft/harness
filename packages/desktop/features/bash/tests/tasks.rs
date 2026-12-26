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

#[test]
fn wait_labels_distinguish_requested_limit_and_observed_outcome() {
    for (input, result, expected) in [
        (
            r#"{"port":3000,"timeout":5000}"#,
            r#"{"met":true,"elapsed_ms":2100}"#,
            "Wait up to 5s · port 3000 · ready · 2.1s",
        ),
        (
            r#"{"port":443,"host":"example.com","timeout":90000}"#,
            r#"{"met":false,"elapsed_ms":30000}"#,
            "Wait up to 1m 30s · port example.com:443 · waited 30.0s",
        ),
        (
            r#"{"task_id":"b1f2","pattern":"ready","timeout":60000}"#,
            r#"{"met":true,"elapsed_ms":640}"#,
            "Wait up to 1m · task b1f2 /ready/ · ready · 640ms",
        ),
        (
            r#"{"path":"/p/out.log","changed":true,"timeout":5000}"#,
            "",
            "Wait up to 5s · out.log to change",
        ),
        (
            r#"{"path":"C:\\work\\report.txt","pattern":"OK"}"#,
            r#"{"met":true}"#,
            "Wait report.txt /OK/ · ready · 2.1s",
        ),
    ] {
        let card = present("Wait", input, result);
        assert_eq!(card.icon, Icon::Named("clock"));
        assert_eq!(card.title, expected);
        assert!(card.body.is_none());
    }
}

#[test]
fn monitor_identifies_the_subject_and_matching_policy() {
    let task = present(
        "Monitor",
        r#"{"task_id":"b1","pattern":"ERROR"}"#,
        r#"{"task_id":"m1","persistent":true}"#,
    );
    assert_eq!(task.title, "Monitor task b1 /ERROR/ · watching");
    assert!(task.body.is_none());
    let command = present(
        "Monitor",
        r#"{"command":"npm run dev","pattern":"ready"}"#,
        r#"{"task_id":"m2","persistent":false}"#,
    );
    assert_eq!(
        command.title,
        "Monitor npm run dev /ready/ · until first match"
    );
}

#[test]
fn reading_output_does_not_imply_the_task_has_stopped() {
    for (result, expected) in [
        (
            r#"{"status":"running","timed_out":true}"#,
            "running · timed out",
        ),
        (r#"{"status":"exited","exit_code":2}"#, "exit 2"),
        (r#"{"status":"killed","exit_code":-1}"#, "killed"),
    ] {
        let card = present(
            "TaskOutput",
            r#"{"task_id":"b1","pattern":"Listening"}"#,
            result,
        );
        assert_eq!(
            card.title,
            format!("TaskOutput b1 /Listening/ · {expected}")
        );
    }
    let card = present(
        "TaskOutput",
        r#"{"task_id":"b1"}"#,
        r#"{"stdout":"\u001b[32mready\u001b[0m","status":"running"}"#,
    );
    assert_eq!(card.title, "TaskOutput b1 · running");
    assert_eq!(card.body.as_deref(), Some("ready"));
}

#[test]
fn broken_payloads_preserve_the_agent_text_and_unrelated_tools_stay_generic() {
    for name in ["Monitor", "Wait", "TaskOutput", "PowerShell"] {
        let card = present(name, "{", "{");
        assert_eq!(card.title, "Agent summary");
        assert_eq!(card.body.as_deref(), Some("Agent output"));
    }
    for name in ["PreviewLogs", "TerminalRead", "TaskStop", "RunShellCommand"] {
        assert_eq!(present(name, "{}", "{}").id, "workspace.generic");
    }
}
