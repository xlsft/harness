//! Task snapshots are plain terminal output even when they contain Markdown or URLs.

use gpui::{
    App, Div, ElementId, HighlightStyle, Rgba, SharedString, Stateful, StyledText, div, prelude::*,
    px,
};
use harness_locales::tt;
use harness_ui::{Theme, icon, mono, panel, row};
use harness_workspace::task::plain_text;
use regex::Regex;
use std::{ops::Range, sync::LazyLock};

pub(super) fn output(id: &str, text: &str, cx: &App) -> Div {
    let theme = Theme::current();

    panel()
        .w_full()
        .min_w_0()
        .child(
            row()
                .px(px(12.))
                .py(px(8.))
                .gap(px(8.))
                .text_size(px(12.))
                .text_color(theme.muted)
                .child(icon("term", 14., theme.muted))
                .child(
                    div()
                        .min_w_0()
                        .truncate()
                        .child(format!("{} · {id}", tt("transcript.task.output"))),
                ),
        )
        .child(output_body(
            SharedString::from(format!("task-{id}")),
            text,
            cx,
        ))
}

pub(super) fn output_body(id: impl Into<ElementId>, text: &str, cx: &App) -> Stateful<Div> {
    let theme = Theme::current();

    let mut text = plain_text(text.to_owned());
    if text.ends_with('\n') {
        text.pop();
    }
    let spans = highlights(&text)
        .map(|(range, color)| {
            (
                range,
                HighlightStyle {
                    color: Some(color.into()),
                    ..Default::default()
                },
            )
        })
        .collect::<Vec<_>>();
    div()
        .id(id)
        .max_h(px(320.))
        .overflow_scroll()
        .whitespace_nowrap()
        .bg(theme.surface)
        .font_family(mono(cx))
        .text_size(px(12.))
        .line_height(px(19.2))
        .px(px(12.))
        .py(px(9.))
        .child(StyledText::new(text).with_highlights(spans))
}

static OUTPUT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?m)(^[^\S\n]*[✓✔]|[0-9]+ passed)|(^[^\S\n]*[↓⚠]|[0-9]+ skipped)|(\b(?:FAIL|failed|Error)\b)|\[skipped\]|\([0-9]+\)|^[^\S\n]*(?:Test Files|Tests|Duration)").unwrap()
});

fn highlights(text: &str) -> impl Iterator<Item = (Range<usize>, Rgba)> + '_ {
    let theme = Theme::current();

    OUTPUT.captures_iter(text).map(move |capture| {
        let color = if capture.get(1).is_some() {
            theme.ok
        } else if capture.get(2).is_some() {
            theme.warn
        } else if capture.get(3).is_some() {
            theme.bad
        } else {
            theme.muted
        };
        (capture.get(0).unwrap().range(), color)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn runner_output_highlights_preserve_utf8_ranges_and_skip_partial_words() {
        let text = "  ✓ café\nTests 2 passed, 1 skipped, 2 failed\nFAIL [skipped] Errors";
        let original = Theme::mode();
        for mode in ["dark", "light"] {
            Theme::set_mode(mode);
            let theme = Theme::current();
            let spans = highlights(text)
                .map(|(range, color)| (&text[range], color))
                .collect::<Vec<_>>();
            assert_eq!(
                spans,
                [
                    ("  ✓", theme.ok),
                    ("Tests", theme.muted),
                    ("2 passed", theme.ok),
                    ("1 skipped", theme.warn),
                    ("failed", theme.bad),
                    ("FAIL", theme.bad),
                    ("[skipped]", theme.muted)
                ]
            );
        }
        Theme::set_mode(original);
    }
}
