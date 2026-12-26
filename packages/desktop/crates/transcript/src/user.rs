use gpui::{Div, HighlightStyle, StyledText, div, prelude::*, px, relative};
use harness_ui::{Theme, column};

/// Right-aligned author content shared by the main transcript and side conversations.
pub fn user_bubble() -> Div {
    let theme = Theme::current();

    column()
        .max_w(relative(0.78))
        .gap(px(7.))
        .line_height(px(20.))
        .text_color(theme.strong)
        .bg(theme.hover)
        .border_1()
        .border_color(theme.line)
        .px(px(12.))
        .py(px(9.))
}

/// A quoted passage in a conversation or draft.
pub fn message_quote(text: &str) -> Div {
    quote_frame().child(text.to_owned())
}

fn quote_frame() -> Div {
    let theme = Theme::current();

    div()
        .min_w_0()
        .border_l_2()
        .border_color(theme.line_strong)
        .pl(px(9.))
        .text_size(px(12.))
        .text_color(theme.muted)
}

fn passages(text: &str) -> Vec<(bool, String)> {
    let mut groups: Vec<(bool, String)> = Vec::new();
    for line in text.lines() {
        let quote = line.strip_prefix('>');
        let quoted = quote.is_some();
        let content = quote.map_or(line, |rest| {
            rest.strip_prefix(char::is_whitespace).unwrap_or(rest)
        });
        if let Some((kind, block)) = groups.last_mut()
            && *kind == quoted
        {
            block.push('\n');
            block.push_str(content);
        } else {
            groups.push((quoted, content.to_owned()));
        }
    }
    groups.retain(|(quoted, text)| *quoted || !text.trim().is_empty());
    groups
}

fn mentions(text: &str) -> impl Iterator<Item = std::ops::Range<usize>> + '_ {
    text.match_indices('@').filter_map(|(start, _)| {
        let end = text[start + 1..]
            .bytes()
            .take_while(|b| b.is_ascii_alphanumeric() || b"_./-".contains(b))
            .count();
        (end != 0).then_some(start..start + 1 + end)
    })
}

pub(super) fn sections(
    text: &str,
    part: usize,
    layer: crate::selection::Layer,
) -> impl Iterator<Item = Div> {
    let theme = Theme::current();

    passages(text)
        .into_iter()
        .enumerate()
        .map(move |(index, (quoted, text))| {
            let block = (part, index);
            let text = if quoted { text } else { text.trim().to_owned() };
            let highlights = mentions(&text).filter(|_| !quoted).map(|range| {
                (
                    range,
                    HighlightStyle {
                        color: Some(theme.accent.into()),
                        background_color: Some(gpui::Hsla::from(theme.accent).opacity(0.15)),
                        ..Default::default()
                    },
                )
            });
            let range = layer.range(block, text.len());
            let selection = (!range.is_empty()).then(|| (range, harness_ui::selection_style()));
            let styled = StyledText::new(text.clone())
                .with_highlights(gpui::combine_highlights(highlights, selection));
            let body = layer.wrap(block, text.into(), styled, vec![]);
            if quoted {
                quote_frame().child(body)
            } else {
                body
            }
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn separate_reply_sections_keep_multiline_quotes_and_indent() {
        assert_eq!(
            passages("> first\n>   second\n\nanswer\n>next"),
            [
                (true, "first\n  second".to_owned()),
                (false, "\nanswer".to_owned()),
                (true, "next".to_owned()),
            ]
        );
    }

    #[test]
    fn mention_highlights_follow_utf8_boundaries() {
        let text = "東京 @src/lib.rs, @ @test-x";
        assert_eq!(
            mentions(text).map(|range| &text[range]).collect::<Vec<_>>(),
            ["@src/lib.rs", "@test-x"]
        );
    }
}
