use harness_agents::TOOLS;
use harness_wire::harness::agent::v1::{
    SubagentInfo, SubagentState, SubagentStep, SubagentStepStatus, ToolCallFinished,
    ToolCallStarted,
};
use harness_workspace::{Card, Context, Icon, Registry, ToolCall};

fn present(name: &str, input: &str, agent: Option<&SubagentInfo>) -> Card {
    let start = ToolCallStarted {
        name: name.into(),
        input_json: input.into(),
        summary: "Start a review".into(),
        tool_use_id: "spawn".into(),
    };
    let finished = ToolCallFinished {
        tool_use_id: start.tool_use_id.clone(),
        ..Default::default()
    };
    Registry::new(&[TOOLS]).unwrap().present(
        ToolCall {
            started: Some(&start),
            finished: Some(&finished),
            subagent: agent,
            ..Default::default()
        },
        Context::default(),
    )
}

#[test]
fn a_completed_spawn_keeps_showing_latest_steps_until_the_agent_reports() {
    let input = r#"{"description":"Review docs","subagent_type":"Explore","prompt":"private"}"#;
    let mut agent = SubagentInfo {
        tool_use_id: "spawn".into(),
        state: SubagentState::Running.into(),
        model: "reviewer".into(),
        steps: vec![
            SubagentStep {
                tool: "Read".into(),
                target: "guide.md".into(),
                status: SubagentStepStatus::Done.into(),
                ..Default::default()
            },
            SubagentStep {
                tool: "Grep".into(),
                target: "example".into(),
                status: SubagentStepStatus::Running.into(),
                ..Default::default()
            },
        ],
        tool_calls: 9,
        input_tokens: 1100,
        output_tokens: 200,
        ..Default::default()
    };
    for name in ["Agent", "Task"] {
        let card = present(name, input, Some(&agent));
        assert_eq!(card.title, "Agent · Explore · Review docs");
        assert_eq!(card.icon, Icon::Named("agent"));
        assert_eq!(
            card.body.as_deref(),
            Some("reviewer\n✓ Read guide.md\n› Grep example\n9 tool calls · 1.3k tok")
        );
    }
    agent.state = SubagentState::Finished.into();
    agent.report = "Found a typo".into();
    assert_eq!(
        present("Agent", input, Some(&agent)).body.as_deref(),
        Some("Found a typo\n9 tool calls · 1.3k tok")
    );
}

#[test]
fn failure_uses_the_report_error_and_omits_zero_token_usage() {
    let agent = SubagentInfo {
        state: SubagentState::Failed.into(),
        error: "Review aborted".into(),
        ..Default::default()
    };
    let card = present("Task", "{}", Some(&agent));
    assert_eq!(card.title, "Agent · general-purpose · Start a review");
    assert_eq!(card.body.as_deref(), Some("Review aborted\n0 tool calls"));
}

#[test]
fn workflow_targets_prioritize_names_then_resume_ids_then_paths() {
    for (input, expected) in [
        (
            r#"{"name":"review","resume_from":"id","script_path":"a.js"}"#,
            "Workflow review",
        ),
        (
            r#"{"resume_from":"id","script_path":"a.js"}"#,
            "Workflow id",
        ),
        (r#"{"script_path":"a.js"}"#, "Workflow a.js"),
        ("{", "Workflow Start a review"),
    ] {
        assert_eq!(present("Workflow", input, None).title, expected);
    }
}

#[test]
fn communication_titles_only_show_the_recipient() {
    let input = r#"{"to":"reviewer","message":"private","description":"private"}"#;
    assert_eq!(
        present("SendMessage", input, None).title,
        "SendMessage reviewer"
    );
    assert_eq!(present("ListAgents", "{}", None).title, "ListAgents agents");
    assert_eq!(present("AgentExtra", input, None).id, "workspace.generic");
}

#[test]
fn a_resumed_agent_hides_its_previous_report_until_it_finishes() {
    let mut agent = SubagentInfo {
        state: SubagentState::Queued.into(),
        report: "Previous turn".into(),
        steps: vec![SubagentStep {
            tool: "Read".into(),
            target: "old.txt".into(),
            status: SubagentStepStatus::Failed.into(),
            ..Default::default()
        }],
        tool_calls: 1,
        ..Default::default()
    };
    for state in [
        SubagentState::Unspecified,
        SubagentState::Queued,
        SubagentState::Running,
    ] {
        agent.state = state.into();
        let card = present("Agent", "{}", Some(&agent));
        assert_eq!(card.body.as_deref(), Some("✕ Read old.txt\n1 tool call"));
    }
}
