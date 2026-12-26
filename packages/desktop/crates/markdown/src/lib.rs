//! Inert Markdown for GPUI text surfaces.

use gpui::{Div, ElementId, SharedString, StyledText, TextRun, prelude::*, px};
use harness_ui::{Theme, column};
use std::rc::Rc;

mod block;
mod document;
mod speech;

pub use speech::speakable;

/// Parse a Markdown fragment and render it without loading remote resources or executing HTML.
pub fn render(source: &str, theme: &Theme) -> StyledText {
    document::parse(source, theme, |_| {}).styled()
}

/// Render top-level blocks separately so the container can control paragraph spacing.
/// Lists, tables and blank lines inside code stay within their original block.
pub fn paragraphs(source: &str, theme: &Theme) -> Vec<StyledText> {
    document::split(source, theme)
        .into_iter()
        .map(document::Document::styled)
        .collect()
}

/// Extract readable text for copying, keeping code, line breaks and list markers.
pub fn plain_text(source: &str, theme: &Theme) -> String {
    document::parse(source, theme, |_| {}).text
}

/// Optional host decoration for measured text. Arguments are the block index, display text,
/// styled runs (empty for inherited code style), and byte positions of visual padding.
pub type TextLayer = Rc<dyn Fn(usize, SharedString, Vec<TextRun>, Vec<usize>) -> Div>;

/// Lay out the document with separate native code panels and copy controls.
/// Use a stable ID unique to this fragment within the parent element.
pub fn blocks(id: impl Into<ElementId>, source: &str, theme: &Theme) -> impl IntoElement {
    decorated_blocks(id, source, theme, None)
}

/// Render blocks through an optional text layer while retaining the same code controls.
pub fn decorated_blocks(
    id: impl Into<ElementId>,
    source: &str,
    theme: &Theme,
    layer: Option<TextLayer>,
) -> impl IntoElement {
    column()
        .id(id)
        .w_full()
        .min_w_0()
        .gap(px(10.))
        .text_size(px(13.))
        .line_height(px(21.))
        .children(
            document::split(source, theme)
                .into_iter()
                .enumerate()
                .map(|(index, part)| block::Block {
                    index,
                    part,
                    layer: layer.clone(),
                    theme: *theme,
                }),
        )
}

#[cfg(test)]
mod tests;
