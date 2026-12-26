//! Inert Markdown for GPUI text surfaces.

use gpui::StyledText;
use harness_ui::Theme;

mod document;

/// Parse a Markdown fragment and render it without loading remote resources or executing HTML.
pub fn render(source: &str, theme: &Theme) -> StyledText {
    let doc = document::parse(source, theme, |_| {});
    StyledText::new(doc.text).with_highlights(doc.highlights)
}

/// Render top-level blocks separately so the container can control paragraph spacing.
/// Lists, tables and blank lines inside code stay within their original block.
pub fn paragraphs(source: &str, theme: &Theme) -> Vec<StyledText> {
    let mut blocks = Vec::new();
    let mut append = |doc: &mut document::Document| {
        if doc.text.is_empty() {
            return;
        }
        let block = std::mem::take(doc);
        blocks.push(StyledText::new(block.text).with_highlights(block.highlights));
    };
    let mut tail = document::parse(source, theme, &mut append);
    append(&mut tail);
    blocks
}

#[cfg(test)]
mod tests;
