//! Editable, focusable text for native forms.
mod buffer;
mod history;
mod ime;
mod keys;

use std::ops::Range;

use buffer::Buffer;
use gpui::{
    App, Bounds, Context, ElementInputHandler, EventEmitter, FocusHandle, Focusable,
    HighlightStyle, IntoElement, MouseButton, MouseDownEvent, MouseMoveEvent, Pixels, Point,
    Render, ScrollHandle, SharedString, StyledText, TextLayout, UnderlineStyle, Window, canvas,
    div, fill, point, prelude::*, px, size,
};
use harness_ui::{MONO, Theme};

pub use keys::{Direction, Edit, Key, init};

/// Emitted on Enter outside of IME composition. The owner decides when to clear the value.
pub struct Submit;

/// Emitted for edits made by the user, including composition updates.
pub struct Changed;

/// Emitted when the user navigates within the value without changing the text.
pub struct Moved;

/// Clipboard content containing an image, forwarded without changing the text selection.
pub struct Pasted(pub gpui::ClipboardItem);

/// Native text control with a UTF-8 value and platform UTF-16 input support.
pub struct TextInput {
    focus: FocusHandle,
    buffer: Buffer,
    placeholder: SharedString,
    multiline: bool,
    embedded: bool,
    layout: Option<TextLayout>,
    scroll: ScrollHandle,
    reveal: bool,
}

impl EventEmitter<Submit> for TextInput {}
impl EventEmitter<Changed> for TextInput {}
impl EventEmitter<Moved> for TextInput {}
impl EventEmitter<Pasted> for TextInput {}

impl Focusable for TextInput {
    fn focus_handle(&self, _: &App) -> FocusHandle {
        self.focus.clone()
    }
}

impl TextInput {
    /// Create a wrapping input. Shift-Enter inserts a line break.
    pub fn new(
        placeholder: impl Into<SharedString>,
        _: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        Self {
            focus: cx.focus_handle().tab_stop(true),
            buffer: Buffer::default(),
            placeholder: placeholder.into(),
            multiline: true,
            embedded: false,
            layout: None,
            scroll: ScrollHandle::new(),
            reveal: false,
        }
    }

    /// Create a wrapping input for a parent that provides padding, border and focus indication.
    pub fn embedded(
        placeholder: impl Into<SharedString>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        Self {
            embedded: true,
            ..Self::new(placeholder, window, cx)
        }
    }

    /// Change the empty-field hint without mutating the draft or its history.
    pub fn set_placeholder(&mut self, text: impl Into<SharedString>, cx: &mut Context<Self>) {
        self.placeholder = text.into();
        cx.notify();
    }

    /// Create a one-line field that flattens multiline clipboard content.
    pub fn single_line(
        placeholder: impl Into<SharedString>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        Self {
            multiline: false,
            ..Self::new(placeholder, window, cx)
        }
    }

    /// Return the current value, preserving whitespace.
    pub fn value(&self) -> &str {
        &self.buffer.text
    }

    /// Byte offset of the moving end of the selection.
    pub fn cursor(&self) -> usize {
        self.buffer.head
    }

    /// Ordered UTF-8 byte range of the selection.
    pub fn selection(&self) -> Range<usize> {
        self.buffer.selection()
    }

    /// Whether the current edit is controlled by an input method.
    pub fn composing(&self) -> bool {
        self.buffer.marked.is_some()
    }

    /// Replace a token as one undoable edit, moving the caret after the insertion.
    /// Reject invalid byte ranges and never interrupt an active IME composition.
    pub fn replace(&mut self, range: Range<usize>, text: &str, cx: &mut Context<Self>) -> bool {
        if self.composing() || self.value().get(range.clone()).is_none() {
            return false;
        }
        self.buffer.replace(Some(range), &self.normalize(text));
        self.changed(cx);
        true
    }

    /// Restore a draft with a fresh undo history and the caret at its end.
    pub fn set_value(&mut self, text: impl Into<String>, _: &mut Window, cx: &mut Context<Self>) {
        let text = self.normalize(&text.into());
        self.buffer.reset(text);
        self.reveal_caret(cx);
    }

    fn normalize(&self, text: &str) -> String {
        let newline = if self.multiline { "\n" } else { " " };
        text.replace("\r\n", newline).replace(['\r', '\n'], newline)
    }

    fn changed(&mut self, cx: &mut Context<Self>) {
        self.reveal_caret(cx);
        cx.emit(Changed);
    }

    fn moved(&mut self, cx: &mut Context<Self>) {
        self.reveal_caret(cx);
        cx.emit(Moved);
    }

    fn reveal_caret(&mut self, cx: &mut Context<Self>) {
        self.reveal = true;
        cx.notify();
    }

    fn index(&self, position: Point<Pixels>) -> usize {
        let Some(layout) = &self.layout else { return 0 };
        let index = layout
            .index_for_position(position)
            .unwrap_or_else(|nearest| nearest);
        self.value().floor_char_boundary(index)
    }

    fn mouse_down(&mut self, event: &MouseDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        self.focus.focus(window);
        self.buffer.click(
            self.index(event.position),
            event.click_count,
            event.modifiers.shift,
        );
        self.moved(cx);
    }

    fn mouse_move(&mut self, event: &MouseMoveEvent, window: &mut Window, cx: &mut Context<Self>) {
        if event.dragging() && self.focus.is_focused(window) {
            self.buffer.select(self.index(event.position), true);
            self.moved(cx);
        }
    }

    fn styled_text(&self, theme: Theme) -> StyledText {
        if self.value().is_empty() {
            return StyledText::new(self.placeholder.clone());
        }
        let highlight = if let Some(range) = self.buffer.marked.clone() {
            (
                range,
                HighlightStyle {
                    underline: Some(UnderlineStyle {
                        thickness: px(1.),
                        ..Default::default()
                    }),
                    ..Default::default()
                },
            )
        } else {
            (
                self.buffer.selection(),
                HighlightStyle {
                    background_color: Some(theme.accent.into()),
                    color: Some(theme.on_accent.into()),
                    ..Default::default()
                },
            )
        };
        StyledText::new(self.buffer.text.clone())
            .with_highlights((!highlight.0.is_empty()).then_some(highlight))
    }

    fn scroll_to(&self, caret: Bounds<Pixels>, window: &Window) {
        let viewport = self.scroll.bounds();
        let x = (viewport.left() - caret.left()).max(px(0.))
            + (viewport.right() - caret.right()).min(px(0.));
        let y = (viewport.top() - caret.top()).max(px(0.))
            + (viewport.bottom() - caret.bottom()).min(px(0.));
        if x != px(0.) || y != px(0.) {
            self.scroll.set_offset(self.scroll.offset() + point(x, y));
            window.request_animation_frame();
        }
    }
}

impl Render for TextInput {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::from_appearance(window.appearance());
        let text = self.styled_text(theme);
        let layout = text.layout().clone();
        self.layout = Some(layout.clone());
        let entity = cx.entity();
        let focused = self.focus.is_focused(window);
        let reveal = std::mem::take(&mut self.reveal);
        let height = px(20.);
        div()
            .w_full()
            .min_w_0()
            .track_focus(&self.focus)
            .key_context(keys::CONTEXT)
            .cursor_text()
            .text_size(px(13.))
            .line_height(height)
            .text_color(if self.value().is_empty() {
                theme.muted
            } else {
                theme.text
            })
            .when(!self.embedded, |field| {
                field
                    .font_family(MONO)
                    .bg(theme.surface)
                    .border_1()
                    .border_color(if focused { theme.accent } else { theme.line })
                    .p_2()
            })
            .when(self.embedded, |field| field.py(px(3.)))
            .on_action(cx.listener(Self::edit))
            .on_action(cx.listener(Self::key))
            .on_mouse_down(MouseButton::Left, cx.listener(Self::mouse_down))
            .on_mouse_move(cx.listener(Self::mouse_move))
            .child(
                div()
                    .id("input")
                    .relative()
                    .w_full()
                    .min_h(height)
                    .max_h(if self.multiline { height * 6 } else { height })
                    .overflow_scroll()
                    .track_scroll(&self.scroll)
                    .when(!self.multiline || self.value().is_empty(), |field| {
                        field.whitespace_nowrap()
                    })
                    .child(text)
                    .child(
                        canvas(
                            |_, _, _| (),
                            move |bounds, _, window, cx| {
                                let input = entity.read(cx);
                                window.handle_input(
                                    &input.focus,
                                    ElementInputHandler::new(bounds, entity.clone()),
                                    cx,
                                );
                                if let Some(origin) = layout.position_for_index(input.buffer.head) {
                                    let caret = Bounds::new(origin, size(px(1.), height));
                                    if reveal {
                                        input.scroll_to(caret, window);
                                    }
                                    if focused && input.buffer.selection().is_empty() {
                                        window.paint_quad(fill(caret, theme.text));
                                    }
                                }
                            },
                        )
                        .absolute()
                        .inset_0(),
                    ),
            )
    }
}
