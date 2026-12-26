//! Comments sent from Changes are rendered with the same numbered code lines.
use crate::{selection::Layer, user_bubble};
use gpui::{App, Div, div, prelude::*, px};
use harness_locales::format_tt;
use harness_ui::{Theme, column, diff_line, icon, row};

pub(super) fn render(text: &str, layer: &Layer, cx: &App) -> Option<Div> {
    let theme = Theme::current();

    let comments = harness_workspace::review::parse(text);
    if comments.is_empty() {
        return None;
    }
    let mut card = user_bubble()
        .w_full()
        .p_0()
        .gap_0()
        .text_size(px(12.))
        .child(
            row()
                .px(px(12.))
                .py(px(6.))
                .gap(px(6.))
                .text_color(theme.muted)
                .child(icon("comment", 12., theme.accent))
                .child(format_tt("transcript.review.comments", &[&comments.len()])),
        );
    for (index, item) in comments.into_iter().enumerate() {
        let path = format!("{}:{}", item.path, item.line);
        let line = diff_line(item.line, item.sign, item.code, cx);
        let body = layer.markdown(index);
        card = card.child(
            column()
                .border_t_1()
                .border_color(theme.line)
                .min_w_0()
                .px(px(12.))
                .pt(px(6.))
                .pb(px(8.))
                .gap(px(4.))
                .child(
                    div()
                        .truncate()
                        .text_color(theme.muted)
                        .text_size(px(11.5))
                        .child(path),
                )
                .child(line)
                .child(body(0, item.text.to_owned().into(), vec![], vec![])),
        );
    }
    Some(card)
}
