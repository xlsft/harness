//! Transcript labels for the agent's terminal tabs.

use harness_workspace::{Action, Icon, ToolPresentation, tool_label, tool_name};

/// Terminal tab calls share the turn's stop action without Bash backgrounding.
pub const TOOLS: &[ToolPresentation] = &[ToolPresentation {
    icon: Icon::Terminal,
    title: |call| match tool_name(call) {
        "TerminalRun" => tool_label(call, &["command"]),
        _ => tool_label(call, &[]),
    },
    actions: &[Action::interrupt()],
    ..ToolPresentation::prefix("terminal.tab", "Terminal")
}];
