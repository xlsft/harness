use gpui::{AnyElement, prelude::*};
use harness_locales::tt;
use harness_ui::{Theme, pane};
use harness_wire::harness::agent::v1::{SessionTool, SlashCommand};
use harness_workspace::slash;

use super::PaneContext;

pub(super) fn matches(query: &str, fields: &[&str]) -> bool {
    query.split_whitespace().all(|term| {
        fields
            .iter()
            .any(|field| field.to_lowercase().contains(term))
    })
}

pub(super) fn availability(tool: &SessionTool) -> &'static str {
    if tool.offered {
        return tt("tools.catalog.status.offered");
    }
    // The client also uses mcp_deferred when the server stopped offering a tool.
    if tool.reason == "deferred"
        || (tool.reason == "mcp_deferred" && tool.detail.starts_with("deferred"))
    {
        return tt("tools.catalog.status.deferred");
    }
    tt("tools.catalog.status.excluded")
}

pub(super) fn tool_row(
    index: usize,
    tool: &SessionTool,
    query: &str,
    theme: Theme,
) -> Option<AnyElement> {
    let source = match tool.source.as_str() {
        "mcp" => "MCP",
        "browser" => tt("pane.browser.title"),
        source => slash::source(source),
    };
    let detail = [source, availability(tool), &tool.detail]
        .into_iter()
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(" · ");
    matches(query, &[&tool.name, &tool.source, &tool.reason, &detail]).then(|| {
        pane::suggestion(("tool", index), tool.name.clone(), detail, theme).into_any_element()
    })
}

pub(super) fn command_row(
    index: usize,
    command: &SlashCommand,
    query: &str,
    theme: Theme,
    ctx: &PaneContext,
) -> Option<AnyElement> {
    let name = format!("/{}", command.name);
    let detail = slash::details(command, true);
    if !matches(query, &[&name, &command.source, &detail]) {
        return None;
    }
    let row = pane::suggestion(("command", index), name.clone(), detail, theme);
    if !slash::eligible(command, true) {
        return Some(row.into_any_element());
    }
    let ctx = ctx.clone();
    Some(
        row.on_click(move |_, window, cx| ctx.append_draft(&name, window, cx))
            .into_any_element(),
    )
}
