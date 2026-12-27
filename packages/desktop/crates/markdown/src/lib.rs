//! Inert Markdown for GPUI text surfaces.

use gpui::{Div, ElementId, SharedString, Stateful, StyledText, TextRun, prelude::*, px};
use harness_ui::column;
use std::rc::Rc;

mod block;
mod document;
mod speech;

pub use speech::speakable;

/// Parse a Markdown fragment and render it without loading remote resources or executing HTML.
pub fn render(source: &str) -> StyledText {
    document::parse(source, |_| {}).styled()
}

/// Render top-level blocks separately so the container can control paragraph spacing.
/// Lists, tables and blank lines inside code stay within their original block.
pub fn paragraphs(source: &str) -> Vec<StyledText> {
    document::split(source)
        .iter()
        .map(document::Document::styled)
        .collect()
}

/// Extract readable text for copying, keeping code, line breaks and list markers.
pub fn plain_text(source: &str) -> String {
    document::parse(source, |_| {}).text
}

/// Optional host decoration for measured text. Arguments are the block index, display text,
/// styled runs (empty for inherited code style), and byte positions of visual padding.
pub type TextLayer = Rc<dyn Fn(usize, SharedString, Vec<TextRun>, Vec<usize>) -> Div>;

/// Lay out the document with separate native code panels and copy controls.
/// Use a stable ID unique to this fragment within the parent element.
pub fn blocks(id: impl Into<ElementId>, source: &str) -> impl IntoElement {
    decorated_blocks(id, source, None)
}

/// Render blocks through an optional text layer while retaining the same code controls.
pub fn decorated_blocks(
    id: impl Into<ElementId>,
    source: &str,
    layer: Option<TextLayer>,
) -> impl IntoElement {
    Prepared::new(source).render(id, layer)
}

/// A parsed document that can be reused across frames and appearance changes.
/// Clones share the same immutable text and semantic spans.
#[derive(Clone)]
pub struct Prepared(Rc<[document::Document]>);

impl Prepared {
    /// Parse a source revision once, without retaining its original Markdown or any UI state.
    pub fn new(source: &str) -> Self {
        Self(document::split(source).into())
    }

    /// Create an owned element tree with the current text layer and a stable fragment ID.
    pub fn render(&self, id: impl Into<ElementId>, layer: Option<TextLayer>) -> Stateful<Div> {
        column()
            .id(id)
            .w_full()
            .min_w_0()
            .gap(px(10.))
            .text_size(px(13.))
            .line_height(px(21.))
            .children((0..self.0.len()).map(|index| block::Block {
                index,
                document: self.clone(),
                layer: layer.clone(),
            }))
    }
}

#[cfg(test)]
mod tests;
