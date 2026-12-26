use gpui::{AnyElement, prelude::*};
use harness_locales::{format_tt, tt};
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

pub(super) fn command_details(command: &SlashCommand) -> String {
    let mut details = vec![slash::source(&command.source).to_owned()];
    let kind = slash::kind(command);
    if !kind.eq_ignore_ascii_case(&details[0]) {
        details.push(kind.to_owned());
    }
    if !command.enabled {
        details.push(tt("common.status.disabled").into());
    } else if slash::eligible(command, true) {
        details.push(tt("tools.catalog.status.available").into());
    } else if command.shadowed_by.is_empty() && !command.model_invocable {
        details.push(tt("common.status.unavailable").into());
    }
    if command.listed {
        details.push(tt("tools.catalog.status.listed").into());
    }
    details.extend([command.argument_hint.clone(), command.description.clone()]);
    details.extend(slash::facts(command));
    details.extend(command.problems.iter().cloned());
    if !command.skipped_fields.is_empty() {
        details.push(format_tt(
            "tools.catalog.skippedFields",
            &[&command.skipped_fields.join(", ")],
        ));
    }
    details.retain(|part| !part.is_empty());
    details.join(" · ")
}

pub(super) fn command_row(
    index: usize,
    command: &SlashCommand,
    query: &str,
    theme: Theme,
    ctx: &PaneContext,
) -> Option<AnyElement> {
    let name = format!("/{}", command.name);
    let detail = command_details(command);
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
