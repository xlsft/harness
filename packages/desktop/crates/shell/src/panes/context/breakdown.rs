use gpui::{Context, Div, Rgba, div, prelude::*, px, relative};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, column, icon, list_action, pane, row, tooltip};
use harness_wire::harness::agent::v1::{
    ContextUsage,
    context_usage::{Category, McpTool},
};

use super::Usage;

fn decimal(value: f64) -> String {
    let formatted = format!("{value:.1}");
    formatted
        .strip_suffix(".0")
        .unwrap_or(&formatted)
        .to_owned()
}

pub(super) fn tokens(count: i64) -> String {
    match count {
        ..1000 => count.to_string(),
        1000..1_000_000 => format!("{}k", decimal(count as f64 / 1000.)),
        _ => format!("{}M", decimal(count as f64 / 1_000_000.)),
    }
}

fn ratio(count: i64, window: i64) -> f64 {
    if window <= 0 {
        return 0.;
    }
    count.max(0) as f64 / window as f64
}

pub(super) fn share(count: i64, window: i64) -> String {
    let percent = ratio(count, window) * 100.;
    if percent > 0. && percent < 0.1 {
        return "<0.1%".into();
    }
    format!("{}%", decimal(percent))
}

fn category_label(category: Category) -> Option<&'static str> {
    Some(match category {
        Category::Messages => tt("session.context.category.messages"),
        Category::McpTools => tt("session.context.category.mcpTools"),
        Category::SystemTools => tt("session.context.category.systemTools"),
        Category::SystemPrompt => tt("session.context.category.systemPrompt"),
        Category::Skills => tt("session.context.category.skills"),
        Category::McpServerInstructions => tt("session.context.category.mcpInstructions"),
        Category::AutocompactBuffer => tt("session.context.category.autoCompactBuffer"),
        Category::FreeSpace => tt("session.context.category.freeSpace"),
        Category::Unspecified => return None,
    })
}

pub(super) fn tool_label(tool: &McpTool) -> String {
    let first = tool.description.lines().next().unwrap_or_default().trim();
    let title = if first.is_empty() { &tool.tool } else { first };
    format!("{} · {title}", tool.server)
}

fn category_row(
    label: &'static str,
    count: i64,
    category: Option<(Rgba, i64)>,
    theme: Theme,
) -> Div {
    row()
        .h(px(24.))
        .gap(px(8.))
        .min_w_0()
        .child(div().flex_none().size(px(8.)).map(|marker| match category {
            Some((color, _)) => marker.bg(color),
            None => marker.border_1().border_color(theme.dimmed),
        }))
        .child(
            div()
                .min_w_0()
                .flex_1()
                .truncate()
                .id(label)
                .tooltip(tooltip(label))
                .when(category.is_none(), |view| view.text_color(theme.muted))
                .child(label),
        )
        .child(div().text_color(theme.strong).child(tokens(count)))
        .child(
            div()
                .w(px(44.))
                .text_right()
                .text_color(theme.muted)
                .children(category.map(|(_, window)| share(count, window))),
        )
}

impl Usage {
    pub(super) fn breakdown(&self, usage: &ContextUsage, theme: Theme, cx: &Context<Self>) -> Div {
        let window = usage.context_window;
        let percent = (ratio(usage.used_tokens, window) * 100.).round() as i64;
        let amount = format!(
            "{}{} / {}",
            if usage.estimated { "~" } else { "" },
            tokens(usage.used_tokens),
            tokens(window)
        );
        let mut bar = row()
            .h(px(6.))
            .flex_none()
            .overflow_hidden()
            .bg(theme.raised);
        let mut categories = column();
        let mut swatches = [
            theme.accent,
            theme.orange,
            theme.ok,
            theme.violet,
            theme.cyan,
        ]
        .into_iter()
        .cycle();
        for entry in &usage.categories {
            let Some(label) = category_label(entry.category()) else {
                continue;
            };
            let color = match entry.category() {
                Category::AutocompactBuffer => theme.dimmed,
                Category::FreeSpace => theme.raised,
                _ => swatches.next().unwrap(),
            };
            bar = bar.child(
                div()
                    .h_full()
                    .w(relative(ratio(entry.tokens, window).min(1.) as f32))
                    .bg(color),
            );
            categories = categories.child(category_row(
                label,
                entry.tokens,
                Some((color, window)),
                theme,
            ));
        }
        let mut body = column()
            .gap(px(8.))
            .flex_none()
            .text_size(px(12.))
            .child(
                row()
                    .gap(px(8.))
                    .justify_between()
                    .child(
                        div()
                            .text_color(theme.strong)
                            .child(format_tt("session.context.usage.percent", &[&percent])),
                    )
                    .child(
                        div()
                            .id("amount")
                            .text_color(theme.muted)
                            .truncate()
                            .when(usage.estimated, |view| {
                                view.tooltip(tooltip(tt("session.context.usage.estimate")))
                            })
                            .child(amount),
                    ),
            )
            .child(bar)
            .child(
                categories
                    .child(category_row(
                        tt("session.context.usage.deferredMcpTools"),
                        usage.deferred_mcp_tools_tokens,
                        None,
                        theme,
                    ))
                    .child(category_row(
                        tt("session.context.usage.deferredSystemTools"),
                        usage.deferred_system_tools_tokens,
                        None,
                        theme,
                    )),
            );
        if !usage.mcp_tools.is_empty() {
            body = body.child(
                list_action(pane::item("mcp-tools", theme), theme)
                    .child(tt("session.context.category.mcpTools"))
                    .child(icon(
                        if self.expanded { "down" } else { "right" },
                        12.,
                        theme.muted,
                    ))
                    .child(
                        div()
                            .flex_1()
                            .text_right()
                            .child(usage.mcp_tools.len().to_string()),
                    )
                    .on_click(cx.listener(|this, _, _, cx| {
                        this.expanded = !this.expanded;
                        cx.notify();
                    })),
            );
            if self.expanded {
                body = body.child(column().children(usage.mcp_tools.iter().enumerate().map(
                    |(index, tool)| {
                        let title = if tool.deferred {
                            format_tt("session.context.usage.deferredLabel", &[&tool.name])
                        } else {
                            tool.name.clone()
                        };
                        pane::item(("tool", index), theme)
                            .tooltip(tooltip(title))
                            .child(
                                div()
                                    .min_w_0()
                                    .flex_1()
                                    .truncate()
                                    .when(tool.deferred, |label| label.text_color(theme.muted))
                                    .child(tool_label(tool)),
                            )
                            .child(div().text_color(theme.strong).child(tokens(tool.tokens)))
                    },
                )));
            }
        }
        let remaining = if usage.autocompact_threshold == 0 {
            tt("session.context.usage.autoCompactDisabled").to_owned()
        } else {
            format_tt(
                "session.context.usage.untilAutoCompact",
                &[&tokens(usage.tokens_until_autocompact)],
            )
        };
        body.child(div().text_color(theme.muted).child(remaining))
    }
}
