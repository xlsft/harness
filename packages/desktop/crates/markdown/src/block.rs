use gpui::{App, StyledText, TextRun, TextStyle, Window, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{Theme, copy_button, mono, panel, row};
use pulldown_cmark::HeadingLevel;

use crate::document::{Document, Kind};

#[derive(IntoElement)]
pub(super) struct Block {
    pub index: usize,
    pub document: crate::Prepared,
    pub layer: Option<crate::TextLayer>,
}

impl RenderOnce for Block {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let part = &self.document.0[self.index];
        let mut view = div().w_full().min_w_0();
        let mut style = window.text_style();
        match &part.kind {
            Kind::Code(info) => {
                return view.child(code_panel(
                    self.index,
                    info,
                    self.document.clone(),
                    mono(cx),
                    self.layer,
                ));
            }
            Kind::Heading(level) => {
                let (size, height) = match level {
                    HeadingLevel::H1 => (22., 29.),
                    HeadingLevel::H2 => (18., 24.),
                    HeadingLevel::H3 => (15., 21.),
                    _ => (13., 21.),
                };
                view = view.text_size(px(size)).line_height(px(height));
                if *level <= HeadingLevel::H3 {
                    style.font_family = mono(cx).into();
                    view = view.font_family(mono(cx));
                }
            }
            Kind::Prose => {}
        }
        if part.inline.is_empty() && self.layer.is_none() {
            return view.child(part.styled());
        }
        let (text, runs, padding) = inline_runs(part, style, mono(cx));
        if let Some(layer) = self.layer {
            return view.child(layer(self.index, text.into(), runs, padding));
        }
        view.child(StyledText::new(text).with_runs(runs))
    }
}

// Insert visual padding only while shaping. The text copied from the document stays unchanged.
pub(super) fn inline_runs(
    part: &Document,
    base: TextStyle,
    family: &'static str,
) -> (String, Vec<TextRun>, Vec<usize>) {
    let theme = Theme::current();
    let mut padding = Vec::new();
    let mut text = String::with_capacity(part.text.len());
    let mut runs = Vec::new();
    let mut start = 0;
    for (range, highlight) in &part.highlights {
        if range.start > start {
            text.push_str(&part.text[start..range.start]);
            runs.push(base.to_run(range.start - start));
        }
        let mut style = base.clone().highlight(highlight.resolve(theme));
        let before = text.len();
        if part.inline.binary_search(&range.start).is_ok() {
            style.font_family = family.into();
            padding.push(text.len());
            text.push(' ');
            text.push_str(&part.text[range.clone()]);
            padding.push(text.len());
            text.push(' ');
        } else {
            text.push_str(&part.text[range.clone()]);
        }
        runs.push(style.to_run(text.len() - before));
        start = range.end;
    }
    if start < part.text.len() {
        text.push_str(&part.text[start..]);
        runs.push(base.to_run(part.text.len() - start));
    }
    (text, runs, padding)
}

pub(super) fn code_info(info: &str) -> (&str, Option<&str>) {
    let mut fields = info.split_whitespace();
    let language = fields
        .next()
        .unwrap_or_else(|| tt("markdown.code.plainLanguage"));
    let filename = info.strip_prefix(language).and_then(|rest| {
        let (_, name) = rest.split_once('[')?;
        let (name, _) = name.split_once(']')?;
        (!name.is_empty()).then_some(name)
    });
    (language, filename)
}

fn code_panel(
    index: usize,
    info: &str,
    document: crate::Prepared,
    family: &'static str,
    layer: Option<crate::TextLayer>,
) -> impl IntoElement + use<> {
    let theme = Theme::current();

    let (language, filename) = code_info(info);
    let shell = matches!(language, "bash" | "sh" | "zsh" | "shell" | "console");
    let source = &document.0[index].text;
    let empty = source.is_empty();
    let display = source.strip_suffix('\n').unwrap_or(source);
    let mut body = row()
        .id("code-body")
        .w_full()
        .min_w_0()
        .items_start()
        .overflow_x_scroll()
        .font_family(family)
        .text_size(px(12.5))
        .line_height(px(21.))
        .py(px(10.))
        .px(px(14.))
        .gap(px(14.));
    if !shell && !empty {
        let numbers = (1..=display.split('\n').count())
            .map(|line| line.to_string())
            .collect::<Vec<_>>()
            .join("\n");
        body = body.child(
            div()
                .flex_none()
                .text_right()
                .text_color(theme.muted)
                .child(numbers),
        );
    }
    body = body.child(
        div()
            .flex_none()
            .whitespace_nowrap()
            .map(|view| match layer {
                Some(layer) => view.child(layer(index, display.to_owned().into(), vec![], vec![])),
                None => view.child(display.to_owned()),
            }),
    );
    let header = row()
        .w_full()
        .gap(px(10.))
        .pl(px(12.))
        .pr(px(8.))
        .py(px(3.))
        .border_b_1()
        .border_color(theme.line)
        .text_size(px(11.5))
        .text_color(theme.muted)
        .child(
            div()
                .min_w_0()
                .truncate()
                .px(px(5.))
                .border_1()
                .border_color(theme.line)
                .text_color(theme.strong)
                .child(language.to_owned()),
        )
        .child(
            div()
                .flex_1()
                .min_w_0()
                .truncate()
                .children(filename.map(str::to_owned)),
        )
        .child(
            copy_button(
                "copy",
                "clipboard",
                if empty {
                    tt("markdown.code.empty")
                } else {
                    tt("markdown.code.copy")
                },
                move || document.0[index].text.clone(),
            )
            .disabled(empty),
        );
    panel()
        .id(("code", index))
        .w_full()
        .min_w_0()
        .child(header)
        .child(body)
}
