//! The theme sample is painted with the candidate's tokens, including its status colors.

use gpui::{Div, Rgba, div, prelude::*, px, relative};
use harness_ui::{Palette, column, row};

fn line(width: f32, color: Rgba) -> Div {
    div().w(relative(width)).h(px(4.)).bg(color)
}

pub(super) fn sample(palette: &Palette) -> Div {
    let colors = palette.tokens();
    let chip = palette
        .radius("chip")
        .strip_suffix("px")
        .and_then(|value| value.parse::<f32>().ok())
        .unwrap_or_default();
    let sidebar = column()
        .w(relative(0.30))
        .h_full()
        .bg(colors.surface)
        .border_r_1()
        .border_color(colors.divider)
        .gap(px(5.))
        .px(px(7.))
        .pt(px(9.))
        .child(line(0.70, colors.text))
        .child(
            line(0.85, colors.raised)
                .border_l_2()
                .border_color(colors.accent),
        )
        .child(line(0.60, colors.dimmed))
        .child(line(0.75, colors.dimmed));
    let message = row().justify_end().child(
        line(0.55, colors.hover)
            .h(px(11.))
            .rounded(px(chip))
            .border_1()
            .border_color(colors.line),
    );
    let statuses = row()
        .gap(px(3.))
        .child(line(0.18, colors.ok))
        .child(line(0.12, colors.warn))
        .child(line(0.10, colors.pink));
    let composer = row()
        .h(px(16.))
        .rounded(px(chip))
        .justify_end()
        .pr(px(2.))
        .bg(colors.surface)
        .border_1()
        .border_color(colors.accent)
        .child(
            div()
                .size(px(10.))
                .rounded(px(chip.min(3.)))
                .bg(colors.accent),
        );
    row()
        .h(px(92.))
        .w_full()
        .bg(colors.ground)
        .child(sidebar)
        .child(
            column()
                .flex_1()
                .h_full()
                .px(px(9.))
                .pt(px(9.))
                .pb(px(7.))
                .gap(px(6.))
                .child(message)
                .child(line(0.90, colors.text))
                .child(line(0.70, colors.muted))
                .child(statuses)
                .child(div().flex_1())
                .child(composer),
        )
}
