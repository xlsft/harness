//! Window-local selection across paragraphs of a single authored message.
use std::{cell::RefCell, collections::BTreeMap, ops::Range, rc::Rc};

use gpui::{
    ClipboardItem, Context, Div, FocusHandle, KeyDownEvent, MouseButton, MouseMoveEvent,
    SharedString, StyledText, TextRun, WeakEntity, div, prelude::*,
};
use harness_ui::{Theme, closest_index, selection_style};

use crate::Transcript;

type Block = (usize, usize);
type Endpoint = (Block, usize);
type Document = Rc<RefCell<BTreeMap<Block, Piece>>>;

struct Piece {
    text: SharedString,
    padding: Vec<usize>,
}

impl Piece {
    fn append(&self, range: Range<usize>, result: &mut String) {
        let Some(text) = self.text.get(range.clone()) else {
            return;
        };
        if self.padding.is_empty() {
            result.push_str(text);
            return;
        }
        for (offset, ch) in text.char_indices() {
            if self.padding.binary_search(&(range.start + offset)).is_err() {
                result.push(ch);
            }
        }
    }
}

#[derive(Clone, Copy)]
struct Span {
    event: usize,
    anchor: Endpoint,
    head: Endpoint,
}

impl Span {
    fn range(self, block: Block, len: usize) -> Range<usize> {
        let (first, start) = self.anchor.min(self.head);
        let (last, end) = self.anchor.max(self.head);
        if block < first || block > last {
            return 0..0;
        }
        let from = if block == first { start.min(len) } else { 0 };
        let to = if block == last { end.min(len) } else { len };
        from..to
    }

    fn text(self, document: &BTreeMap<Block, Piece>) -> String {
        let mut text = String::new();
        let mut previous = None;
        for (&block, piece) in document {
            let range = self.range(block, piece.text.len());
            if range.is_empty() {
                continue;
            }
            if let Some(part) = previous {
                text.push_str(if part == block.0 { "\n\n" } else { "\n" });
            }
            piece.append(range, &mut text);
            previous = Some(block.0);
        }
        text
    }
}

#[derive(Default)]
pub(super) struct Selection {
    pub focus: Option<FocusHandle>,
    span: Option<Span>,
    dragging: bool,
    text: String,
}

impl Selection {
    pub fn clear(&mut self) {
        self.span = None;
        self.dragging = false;
        self.text.clear();
    }

    pub fn end(&mut self) {
        self.dragging = false;
    }

    pub fn text(&self, event: usize) -> Option<&str> {
        self.span
            .filter(|span| span.event == event && !self.text.trim().is_empty())
            .map(|_| self.text.as_str())
    }

    pub fn keyboard(&mut self, event: &KeyDownEvent, cx: &mut Context<Transcript>) {
        let key = &event.keystroke;
        if key.key == "escape" {
            self.clear();
            cx.notify();
        } else if key.key == "c"
            && (key.modifiers.platform || key.modifiers.control)
            && !self.text.is_empty()
        {
            cx.write_to_clipboard(ClipboardItem::new_string(self.text.clone()));
        } else {
            return;
        }
        cx.stop_propagation();
    }
}

/// Only the currently painted message owns its shaped blocks. Persist endpoints, never layouts.
#[derive(Clone)]
pub(super) struct Layer {
    event: usize,
    span: Option<Span>,
    document: Document,
    owner: WeakEntity<Transcript>,
    theme: Theme,
}

impl Layer {
    pub fn new(
        event: usize,
        selection: &Selection,
        theme: Theme,
        cx: &Context<Transcript>,
    ) -> Self {
        Self {
            event,
            span: selection.span.filter(|span| span.event == event),
            document: Default::default(),
            owner: cx.weak_entity(),
            theme,
        }
    }

    pub fn markdown(&self, part: usize) -> harness_markdown::TextLayer {
        let layer = self.clone();
        Rc::new(move |index, text, runs, padding| {
            let block = (part, index);
            let range = layer.range(block, text.len());
            let styled = if runs.is_empty() {
                StyledText::new(text.clone()).with_highlights(
                    (!range.is_empty()).then(|| (range, selection_style(layer.theme))),
                )
            } else {
                StyledText::new(text.clone()).with_runs(mark(runs, range, layer.theme))
            };
            layer.wrap(block, text, styled, padding)
        })
    }

    pub fn range(&self, block: Block, len: usize) -> Range<usize> {
        self.span.map_or(0..0, |span| span.range(block, len))
    }

    pub fn wrap(
        &self,
        block: Block,
        text: SharedString,
        styled: StyledText,
        padding: Vec<usize>,
    ) -> Div {
        self.document
            .borrow_mut()
            .insert(block, Piece { text, padding });
        let event = self.event;
        let owner = self.owner.clone();
        let drag = self.owner.clone();
        let document = self.document.clone();
        let down = styled.layout().clone();
        let layout = down.clone();
        div()
            .min_w_0()
            .cursor_text()
            .debug_selector(move || format!("passage-{}-{}", block.0, block.1))
            .on_mouse_down(MouseButton::Left, move |mouse, window, cx| {
                let position = (block, closest_index(&down, mouse.position));
                let _ = owner.update(cx, |view, cx| {
                    let state = &mut view.selection;
                    if let Some(focus) = &state.focus {
                        focus.focus(window)
                    }
                    state.span = Some(Span {
                        event,
                        anchor: position,
                        head: position,
                    });
                    state.dragging = true;
                    state.text.clear();
                    cx.notify();
                });
            })
            .on_mouse_move(move |mouse: &MouseMoveEvent, _, cx| {
                if !mouse.dragging() {
                    return;
                }
                let _ = drag.update(cx, |view, cx| {
                    let state = &mut view.selection;
                    let Some(span) = state
                        .span
                        .as_mut()
                        .filter(|span| span.event == event && state.dragging)
                    else {
                        return;
                    };
                    let head = (block, closest_index(&layout, mouse.position));
                    if head == span.head {
                        return;
                    }
                    span.head = head;
                    state.text = span.text(&document.borrow());
                    cx.notify();
                });
            })
            .child(styled)
    }
}

fn mark(runs: Vec<TextRun>, range: Range<usize>, theme: Theme) -> Vec<TextRun> {
    if range.is_empty() {
        return runs;
    }
    let style = selection_style(theme);
    let mut start = 0;
    let mut result = Vec::with_capacity(runs.len() + 2);
    for run in runs {
        let end = start + run.len;
        let from = range.start.clamp(start, end);
        let to = range.end.clamp(start, end);
        if from > start {
            result.push(TextRun {
                len: from - start,
                ..run.clone()
            });
        }
        if to > from {
            result.push(TextRun {
                len: to - from,
                color: style.color.unwrap_or(run.color),
                background_color: style.background_color,
                ..run.clone()
            });
        }
        if end > to {
            result.push(TextRun {
                len: end - to,
                ..run
            });
        }
        start = end;
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn backward_selection_skips_only_synthetic_padding() {
        let document = BTreeMap::from([
            (
                (0, 0),
                Piece {
                    text: "a  東京  b".into(),
                    padding: vec![2, 9],
                },
            ),
            (
                (0, 1),
                Piece {
                    text: "end!".into(),
                    padding: vec![],
                },
            ),
        ]);
        let span = Span {
            event: 5,
            anchor: ((0, 1), 3),
            head: ((0, 0), 1),
        };
        assert_eq!(span.text(&document), " 東京 b\n\nend");
        assert_eq!(
            span.text(&document),
            Span {
                head: span.anchor,
                anchor: span.head,
                ..span
            }
            .text(&document)
        );
    }

    #[test]
    fn selection_keeps_the_original_font_and_byte_count() {
        let style = gpui::TextStyle::default();
        let runs = mark(vec![style.to_run(3), style.to_run(5)], 1..5, Theme::dark());
        assert_eq!(
            runs.iter().map(|run| run.len).collect::<Vec<_>>(),
            [1, 2, 2, 3]
        );
        assert_eq!(runs[1].font, runs[0].font);
        assert!(runs[1].background_color.is_some());
        assert!(runs[3].background_color.is_none());
    }
}
