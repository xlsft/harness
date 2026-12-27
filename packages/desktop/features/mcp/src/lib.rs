//! Display MCP server and tool names without interpreting provider output.

use harness_workspace::{Icon, Matcher, ToolCall, ToolPresentation, tool_name};

const MCP_PREFIX: &str = "mcp__";

/// A more specific server family or exact tool can override this presentation.
pub const TOOLS: &[ToolPresentation] = &[ToolPresentation {
    id: "mcp.tool",
    matches: Matcher::Prefix(MCP_PREFIX),
    icon: Icon::Tool,
    title,
    warning: None,
    patch: None,
    net_patch: None,
    group: |_| None,
    body: |_| None,
    actions: &[],
}];

fn title(call: ToolCall<'_>) -> Option<String> {
    // Only the first double underscore separates the server from the tool.
    let (server, tool) = tool_name(call).strip_prefix(MCP_PREFIX)?.split_once("__")?;
    if server.is_empty()
        || server.starts_with('_')
        || tool.is_empty()
        || tool.contains(['\n', '\r', '\u{2028}', '\u{2029}'])
    {
        return None;
    }
    Some(format!("{server} · {tool}"))
}
