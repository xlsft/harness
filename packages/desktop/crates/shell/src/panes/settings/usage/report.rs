use gpui::{Context, Div, FontWeight, Rgba, div, prelude::*, px, relative};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, column, pane, row, tooltip};
use harness_wire::harness::llm::v1::{UsageReport, UsageTotals, UsageUser};
use harness_workspace::tokens;

use super::super::activity::activity;
use super::{Scope, Usage, chart::Chart, name};

pub(super) fn money(n: f64) -> String {
    if n == 0. {
        "$0".into()
    } else if n < 0.01 {
        "<$0.01".into()
    } else if n < 10. {
        format!("${n:.2}")
    } else if n < 1000. {
        format!("${n:.1}")
    } else {
        format!("${n:.0}")
    }
}

pub(super) fn cost(t: UsageTotals) -> String {
    if t.cost_usd == 0. && t.unpriced_tokens == t.total_tokens {
        return "—".into();
    }
    let mut value = money(t.cost_usd);
    if t.unpriced_tokens > 0 {
        value.push('+');
    }
    value
}

pub(super) fn priced(report: &UsageReport) -> bool {
    report
        .totals
        .is_some_and(|t| t.unpriced_tokens < t.total_tokens)
}

pub(super) fn tile() -> Div {
    let theme = Theme::current();

    column()
        .min_w_0()
        .flex_none()
        .bg(theme.surface)
        .rounded(px(10.))
        .gap(px(4.))
        .p(px(12.))
}

pub(super) fn summary(report: &UsageReport) -> Div {
    let theme = Theme::current();

    let t = report.totals.unwrap_or_default();
    let count = report.models.len();
    let tiles = [
        (
            tt("settings.usage.tokens"),
            tokens(t.total_tokens),
            format_tt(
                "settings.usage.io",
                &[&tokens(t.input_tokens), &tokens(t.output_tokens)],
            ),
        ),
        (
            tt("settings.usage.cached"),
            tokens(t.cache_read_tokens),
            format_tt("settings.usage.written", &[&tokens(t.cache_write_tokens)]),
        ),
        (
            tt("settings.usage.requests"),
            t.requests.to_string(),
            if count == 1 {
                tt("settings.usage.oneModel").into()
            } else {
                format_tt("settings.usage.models", &[&count])
            },
        ),
        (
            tt("settings.usage.spend"),
            if priced(report) {
                money(t.cost_usd)
            } else {
                "—".into()
            },
            if t.unpriced_tokens > 0 {
                format_tt("settings.usage.unpriced", &[&tokens(t.unpriced_tokens)])
            } else {
                tt("settings.usage.priced").into()
            },
        ),
    ];
    row()
        .flex_none()
        .gap(px(8.))
        .flex_wrap()
        .children(tiles.map(|(label, value, detail)| {
            tile()
                .flex_1()
                .min_w(px(136.))
                .text_size(px(11.5))
                .text_color(theme.muted)
                .child(label)
                .child(
                    div()
                        .text_size(px(20.))
                        .font_weight(FontWeight::SEMIBOLD)
                        .text_color(theme.strong)
                        .child(value),
                )
                .child(
                    div()
                        .truncate()
                        .text_size(px(11.))
                        .text_color(theme.dimmed)
                        .child(detail),
                )
        }))
}

fn number(text: impl Into<gpui::SharedString>) -> Div {
    div().w(px(76.)).truncate().text_right().child(text.into())
}

fn table(user: bool) -> Div {
    let theme = Theme::current();

    let (title, hint, label) = if user {
        (
            tt("settings.usage.byUser"),
            tt("settings.usage.userHint"),
            tt("settings.usage.user"),
        )
    } else {
        (
            tt("settings.usage.byModel"),
            tt("settings.usage.modelHint"),
            tt("settings.usage.model"),
        )
    };
    column()
        .flex_none()
        .text_size(px(12.))
        .child(pane::caption(title, hint).flex_none())
        .child(
            row()
                .text_color(theme.muted)
                .text_size(px(11.5))
                .py(px(6.))
                .child(div().flex_1().child(label))
                .child(number(tt("settings.usage.requests")))
                .child(number(tt("settings.usage.tokens")))
                .child(number(tt("settings.usage.cost")))
                .when(user, |row| row.child(number(tt("settings.usage.active")))),
        )
}

pub(super) fn label(color: Rgba, title: &str) -> Div {
    row()
        .min_w_0()
        .gap(px(6.))
        .child(div().size(px(8.)).flex_none().bg(color))
        .child(div().truncate().child(title.to_owned()))
}

fn entry(label: Div, t: UsageTotals, priced: bool) -> Div {
    let theme = Theme::current();

    row()
        .border_t_1()
        .border_color(theme.line)
        .py(px(8.))
        .child(label.flex_1().min_w_0().text_color(theme.strong))
        .child(number(t.requests.to_string()))
        .child(number(tokens(t.total_tokens)).text_color(theme.strong))
        .child(number(if priced {
            cost(t)
        } else {
            tt("settings.usage.tokensOnly").into()
        }))
}

impl Chart {
    pub(super) fn models(&self, report: &UsageReport) -> Div {
        let theme = Theme::current();

        table(false).children(report.models.iter().enumerate().map(|(index, model)| {
            let t = model.totals.unwrap_or_default();
            let label = label(self.color(index), &model.display_name).child(
                div()
                    .truncate()
                    .text_color(theme.dimmed)
                    .child(model.provider_name.clone()),
            );
            entry(label, t, model.priced)
                .id(("usage-model", index))
                .when(!model.priced || t.unpriced_tokens > 0, |item| {
                    item.tooltip(tooltip(if model.priced {
                        tt("settings.usage.partial")
                    } else {
                        tt("settings.usage.noPrice")
                    }))
                })
        }))
    }
}

pub(super) fn users(users: &[UsageUser], cx: &Context<Usage>) -> Div {
    let theme = Theme::current();

    table(true).children(users.iter().enumerate().map(|(index, user)| {
        let id = user.user_id.clone();
        let label = row()
            .gap(px(8.))
            .child(div().truncate().child(name(user).to_owned()))
            .when(!user.username.is_empty(), |view| {
                view.child(
                    div()
                        .truncate()
                        .text_color(theme.dimmed)
                        .child(format!("@{}", user.username)),
                )
            });
        harness_ui::list_action(
            entry(label, user.totals.unwrap_or_default(), true)
                .child(number(activity(&user.last_active_at, true)).text_color(theme.muted))
                .id(("usage-user", index)),
        )
        .on_click(
            cx.listener(move |this, _, _, cx| this.filter(this.days, Scope::User(id.clone()), cx)),
        )
    }))
}

pub(super) fn classes(report: &UsageReport) -> Div {
    let theme = Theme::current();

    let peak = report
        .request_classes
        .iter()
        .filter_map(|class| class.totals.map(|t| t.total_tokens))
        .max()
        .unwrap_or(1)
        .max(1);
    column()
        .flex_none()
        .gap(px(8.))
        .child(
            pane::caption(tt("settings.usage.byKind"), tt("settings.usage.kindHint")).flex_none(),
        )
        .children(report.request_classes.iter().map(|class| {
            let label = match class.request_class.as_str() {
                "main" => tt("settings.usage.main"),
                "subagent" => tt("settings.usage.subagents"),
                "compaction" => tt("settings.usage.compaction"),
                "auxiliary" => tt("settings.usage.auxiliary"),
                "other" => tt("settings.usage.other"),
                other => other,
            };
            let total = class.totals.unwrap_or_default().total_tokens;
            row()
                .gap(px(12.))
                .text_size(px(12.))
                .child(
                    div()
                        .w(px(200.))
                        .truncate()
                        .text_color(theme.muted)
                        .child(label.to_owned()),
                )
                .child(
                    div().flex_1().h(px(8.)).bg(theme.raised).child(
                        div()
                            .h_full()
                            .w(relative(total as f32 / peak as f32))
                            .bg(theme.accent),
                    ),
                )
                .child(number(tokens(total)))
        }))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn partial_and_unavailable_prices_are_not_reported_as_complete() {
        assert_eq!(cost(UsageTotals::default()), "—");
        assert_eq!(
            cost(UsageTotals {
                cost_usd: 0.001,
                total_tokens: 2,
                unpriced_tokens: 1,
                ..Default::default()
            }),
            "<$0.01+"
        );
        assert_eq!(money(21.123), "$21.1");
    }
}
