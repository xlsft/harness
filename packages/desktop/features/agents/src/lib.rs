//! Inline presentations for delegated work and agent communication.

use harness_locales::{format_tt, tt};
use harness_session::subagent_running;
use harness_wire::harness::agent::v1::SubagentStepStatus;
use harness_workspace::{
    Icon, ToolCall, ToolPresentation, input_first, input_text, named_target, summary, tokens,
    tool_input,
};

const fn agent(id: &'static str, name: &'static str) -> ToolPresentation {
    ToolPresentation {
        title: description,
        body: progress,
        icon: Icon::Named("agent"),
        ..ToolPresentation::exact(id, name)
    }
}

/// Agent and its historical Task name share one report and progress presentation.
pub const TOOLS: &[ToolPresentation] = &[
    agent("agents.start", "Agent"),
    agent("agents.task", "Task"),
    ToolPresentation {
        title: workflow,
        icon: Icon::Named("agent"),
        ..ToolPresentation::exact("agents.workflow", "Workflow")
    },
    ToolPresentation {
        title: |call| named_target(call, input_text(call, "to")),
        icon: Icon::Named("agent"),
        ..ToolPresentation::exact("agents.send", "SendMessage")
    },
    ToolPresentation {
        title: |call| named_target(call, Some(tt("tools.agents.listTarget").into())),
        icon: Icon::Named("agent"),
        ..ToolPresentation::exact("agents.list", "ListAgents")
    },
];

fn workflow(call: ToolCall<'_>) -> Option<String> {
    named_target(
        call,
        input_first(call, &["name", "resume_from", "script_path"]),
    )
}

fn description(call: ToolCall<'_>) -> Option<String> {
    let input = tool_input(call)?;
    let label = tt("common.label.agent");
    let field = |key: &str| {
        input[key]
            .as_str()
            .map(str::trim)
            .filter(|text| !text.is_empty())
    };
    let kind = field("subagent_type").unwrap_or("general-purpose");
    let description = field("description")
        .map(str::to_owned)
        .or_else(|| summary(call))?;
    Some(format!("{label} · {kind} · {description}"))
}

fn progress(call: ToolCall<'_>) -> Option<String> {
    let agent = call.subagent?;
    let mut lines = Vec::new();
    if subagent_running(agent.state()) {
        if !agent.model.is_empty() {
            lines.push(agent.model.clone());
        }
        for step in &agent.steps {
            let mark = match step.status() {
                SubagentStepStatus::Running => "›",
                SubagentStepStatus::Done => "✓",
                SubagentStepStatus::Failed => "✕",
                SubagentStepStatus::Unspecified => "·",
            };
            lines.push(
                format!("{mark} {} {}", step.tool, step.target)
                    .trim_end()
                    .to_owned(),
            );
        }
    } else if !agent.report.is_empty() {
        lines.push(agent.report.clone());
    } else if !agent.error.is_empty() {
        lines.push(agent.error.clone());
    }
    let mut footer = match agent.tool_calls {
        1 => tt("tools.agents.singleCall").to_owned(),
        count => format_tt("agents.usage.toolCalls", &[&count]),
    };
    let total = agent.input_tokens.saturating_add(agent.output_tokens);
    if total > 0 {
        footer.push_str(" · ");
        footer.push_str(&format_tt("common.usage.tokensShort", &[&tokens(total)]));
    }
    lines.push(footer);
    Some(lines.join("\n"))
}
