use std::ops::Range;

use gpui::{FontStyle, FontWeight, HighlightStyle, StrikethroughStyle, StyledText, px};
use harness_ui::Theme;
use pulldown_cmark::{CodeBlockKind, Event, HeadingLevel, Options, Parser, Tag, TagEnd};

// Repeated list markers can encode deep nesting on a single line.
const LIST_MAX_INDENT: usize = 16;

#[derive(Default)]
pub(super) enum Kind {
    #[default]
    Prose,
    Heading(HeadingLevel),
    Code(String),
}

#[derive(Default)]
pub(super) struct Document {
    pub kind: Kind,
    pub inline: Vec<usize>,
    pub text: String,
    pub highlights: Vec<(Range<usize>, HighlightStyle)>,
    line_breaks: usize,
}

impl Document {
    pub fn styled(self) -> StyledText {
        StyledText::new(self.text).with_highlights(self.highlights)
    }

    fn separate(&mut self, lines: usize) {
        self.line_breaks = self.line_breaks.max(lines);
    }

    fn push(&mut self, text: &str, style: HighlightStyle) {
        if text.is_empty() {
            return;
        }
        if !self.text.is_empty() && self.line_breaks > 0 {
            let existing = self
                .text
                .bytes()
                .rev()
                .take(self.line_breaks)
                .take_while(|&c| c == b'\n')
                .count();
            self.text
                .extend(std::iter::repeat_n('\n', self.line_breaks - existing));
        }
        self.line_breaks = 0;
        let start = self.text.len();
        self.text.push_str(text);
        if style == HighlightStyle::default() {
            return;
        }
        if let Some((range, previous)) = self.highlights.last_mut()
            && *previous == style
            && range.end == start
        {
            range.end = self.text.len();
            return;
        }
        self.highlights.push((start..self.text.len(), style));
    }
}

fn code(theme: &Theme, style: HighlightStyle) -> HighlightStyle {
    HighlightStyle {
        color: Some(theme.strong.into()),
        background_color: Some(theme.hover.into()),
        ..style
    }
}

pub(super) fn split(source: &str, theme: &Theme) -> Vec<Document> {
    let mut blocks = Vec::new();
    let mut append = |doc: &mut Document| {
        if !doc.text.is_empty() || matches!(doc.kind, Kind::Code(_)) {
            blocks.push(std::mem::take(doc));
        }
    };
    let mut tail = parse(source, theme, &mut append);
    append(&mut tail);
    blocks
}

pub(super) fn parse(
    source: &str,
    theme: &Theme,
    mut on_block: impl FnMut(&mut Document),
) -> Document {
    let mut document = Document::default();
    let mut style = HighlightStyle::default();
    let mut parents = Vec::new();
    let mut lists = Vec::new();
    let mut first_cell = true;
    let options =
        Options::ENABLE_STRIKETHROUGH | Options::ENABLE_TASKLISTS | Options::ENABLE_TABLES;
    for event in Parser::new_ext(source, options) {
        if document.line_breaks == 2 && !document.text.is_empty() {
            on_block(&mut document);
        }
        match event {
            Event::Start(tag) => {
                // Flatten nested styles into disjoint UTF-8 byte ranges for GPUI.
                parents.push(style);
                if let Tag::Heading { level, .. } = &tag {
                    document.kind = Kind::Heading(*level);
                }
                match tag {
                    Tag::Heading { .. } | Tag::Strong | Tag::TableHead => {
                        style.font_weight = Some(FontWeight::BOLD);
                        style.color = Some(theme.strong.into());
                    }
                    Tag::Emphasis => style.font_style = Some(FontStyle::Italic),
                    Tag::Strikethrough => {
                        style.strikethrough = Some(StrikethroughStyle {
                            thickness: px(1.),
                            color: None,
                        });
                    }
                    Tag::BlockQuote(_) => {
                        style.color = Some(theme.muted.into());
                        document.push("│ ", style);
                    }
                    Tag::CodeBlock(kind) => {
                        on_block(&mut document);
                        document.kind = Kind::Code(match kind {
                            CodeBlockKind::Fenced(info) => info.into_string(),
                            CodeBlockKind::Indented => String::new(),
                        });
                        style = code(theme, style);
                    }
                    Tag::Link { .. } | Tag::Image { .. } => {
                        style.color = Some(theme.accent_hover.into());
                    }
                    Tag::List(start) => lists.push(start),
                    Tag::Item => {
                        document.separate(1);
                        for _ in 1..lists.len().min(LIST_MAX_INDENT + 1) {
                            document.push("  ", style);
                        }
                        if let Some(Some(number)) = lists.last_mut() {
                            document.push(&format!("{number}. "), style);
                            *number += 1;
                        } else {
                            document.push("• ", style);
                        }
                    }
                    Tag::TableCell => {
                        if !first_cell {
                            document.push(" │ ", style);
                        }
                        first_cell = false;
                    }
                    _ => {}
                }
            }
            Event::End(tag) => {
                style = parents.pop().expect("balanced Markdown events");
                if tag == TagEnd::CodeBlock {
                    on_block(&mut document);
                }
                match tag {
                    TagEnd::List(_) => {
                        lists.pop();
                        document.separate(if lists.is_empty() { 2 } else { 1 });
                    }
                    TagEnd::Paragraph
                    | TagEnd::Heading(_)
                    | TagEnd::CodeBlock
                    | TagEnd::HtmlBlock
                    | TagEnd::Table
                    | TagEnd::BlockQuote(_) => {
                        document.separate(if lists.is_empty() { 2 } else { 1 });
                    }
                    TagEnd::TableHead | TagEnd::TableRow => {
                        document.separate(1);
                        first_cell = true;
                    }
                    _ => {}
                }
            }
            Event::Text(text)
            | Event::Html(text)
            | Event::InlineHtml(text)
            | Event::InlineMath(text)
            | Event::DisplayMath(text)
            | Event::FootnoteReference(text) => document.push(&text, style),
            Event::Code(text) => {
                document.push(&text, code(theme, style));
                if let Some((range, _)) = document.highlights.last() {
                    document.inline.push(range.start);
                }
            }
            Event::SoftBreak | Event::HardBreak => document.push("\n", style),
            Event::Rule => {
                document.push("────", style);
                document.separate(2);
            }
            Event::TaskListMarker(checked) => {
                document.push(if checked { "[x] " } else { "[ ] " }, style)
            }
        }
    }
    document
}
