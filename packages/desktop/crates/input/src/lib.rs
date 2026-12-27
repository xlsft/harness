//! Editable, focusable text for native forms.
mod buffer;
mod confirmation;
mod history;
mod ime;
mod keys;

use std::{cell::OnceCell, ops::Range};

use buffer::Buffer;
use gpui::{
    App, Bounds, Context, ElementInputHandler, EventEmitter, FocusHandle, Focusable,
    HighlightStyle, IntoElement, MouseButton, MouseDownEvent, MouseMoveEvent, Pixels, Point,
    Render, ScrollHandle, SharedString, StyledText, TextLayout, UnderlineStyle, Window, canvas,
    div, fill, point, prelude::*, px, size,
};
use harness_ui::{SANS, Theme, closest_index, icon, mono, selection_style};

pub use confirmation::Confirmation;
pub use keys::{Direction, Edit, Key, init};

const MASK: &str = "•";
const MAX_VISIBLE_LINES: usize = 8;

/// Emitted on Enter outside of IME composition. The owner decides when to clear the value.
pub struct Submit;

/// Emitted for edits made by the user, including composition updates.
pub struct Changed;

/// Emitted when the user navigates within the value without changing the text.
pub struct Moved;

/// Clipboard content containing an image, forwarded without changing the text selection.
pub struct Pasted(pub gpui::ClipboardItem);

/// Empty-field hints can be fixed examples or messages resolved in the current language.
pub enum Placeholder {
    /// Literal hint, such as a URL or time format.
    Text(SharedString),
    /// Resolve the label on render so a mounted input follows language changes.
    Localized(fn() -> &'static str),
}

impl<T: Into<SharedString>> From<T> for Placeholder {
    fn from(text: T) -> Self {
        Self::Text(text.into())
    }
}

impl Placeholder {
    fn resolve(&self) -> SharedString {
        match self {
            Self::Text(text) => text.clone(),
            Self::Localized(label) => label().into(),
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum FieldSize {
    Compact,
    Regular,
    Comfortable,
    Medium,
}

/// Native text control with a UTF-8 value and platform UTF-16 input support.
pub struct TextInput {
    focus: FocusHandle,
    buffer: Buffer,
    display: OnceCell<SharedString>,
    placeholder: Placeholder,
    multiline: bool,
    leading_icon: Option<&'static str>,
    size: FieldSize,
    menu_search: bool,
    filled: bool,
    submit_on_modifier: bool,
    masked: bool,
    embedded: bool,
    layout: Option<TextLayout>,
    scroll: ScrollHandle,
    reveal: bool,
    preferred_x: Option<Pixels>,
    selecting: bool,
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
        placeholder: impl Into<Placeholder>,
        _: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        Self {
            focus: cx.focus_handle().tab_stop(true),
            buffer: Buffer::default(),
            display: OnceCell::new(),
            placeholder: placeholder.into(),
            multiline: true,
            leading_icon: None,
            size: FieldSize::Compact,
            menu_search: false,
            filled: false,
            submit_on_modifier: false,
            masked: false,
            embedded: false,
            layout: None,
            scroll: ScrollHandle::new(),
            reveal: false,
            preferred_x: None,
            selecting: false,
        }
    }

    /// Create a wrapping input for a parent that provides padding, border and focus indication.
    pub fn embedded(
        placeholder: impl Into<Placeholder>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        Self {
            embedded: true,
            ..Self::new(placeholder, window, cx)
        }
    }

    /// Change the empty-field hint without mutating the draft or its history.
    pub fn set_placeholder(&mut self, text: impl Into<Placeholder>, cx: &mut Context<Self>) {
        self.placeholder = text.into();
        cx.notify();
    }

    /// Create a one-line field that flattens multiline clipboard content.
    pub fn single_line(
        placeholder: impl Into<Placeholder>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        Self {
            multiline: false,
            ..Self::new(placeholder, window, cx)
        }
    }

    /// Paint the field with the active surface token on contrasting backgrounds.
    pub fn filled(mut self) -> Self {
        self.filled = true;
        self
    }

    /// Keep a decorative icon inside the field, outside its scrolling text viewport.
    pub fn leading_icon(mut self, name: &'static str) -> Self {
        self.leading_icon = Some(name);
        self
    }

    /// Use the regular 32px single-line field instead of the compact 28px size.
    pub fn regular(mut self) -> Self {
        if !self.multiline {
            self.size = FieldSize::Regular;
        }
        self
    }

    /// Keep the regular label size in a 36px high-contrast single-line field.
    pub fn comfortable(mut self) -> Self {
        if !self.multiline {
            self.size = FieldSize::Comfortable;
        }
        self
    }

    /// Use the 36px medium single-line field with a larger label and icon.
    pub fn medium(mut self) -> Self {
        if !self.multiline {
            self.size = FieldSize::Medium;
        }
        self
    }

    /// Create a form field with normalized text, an empty undo history and the caret at the end.
    pub fn prefilled(
        value: &str,
        multiline: bool,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        let mut field = Self::new("", window, cx);
        field.multiline = multiline;
        field.set_value(value, window, cx);
        field
    }

    /// In a multiline form, use Enter for a newline and Cmd/Ctrl-Enter for submission.
    pub fn submit_on_modifier(mut self) -> Self {
        self.submit_on_modifier = self.multiline;
        self
    }

    /// Let an enclosing menu handle submission and vertical navigation while filtering.
    pub fn menu_search(mut self) -> Self {
        self.menu_search = true;
        self
    }

    /// Create a single-line field that masks secrets and prevents copying them.
    pub fn password(
        placeholder: impl Into<Placeholder>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        Self {
            masked: true,
            ..Self::single_line(placeholder, window, cx)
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
        self.selecting = false;
        self.buffer.reset(text);
        self.display.take();
        self.reveal_caret(cx);
    }

    fn normalize(&self, text: &str) -> String {
        let newline = if self.multiline { "\n" } else { " " };
        text.replace("\r\n", newline).replace(['\r', '\n'], newline)
    }

    fn changed(&mut self, cx: &mut Context<Self>) {
        self.display.take();
        self.reveal_caret(cx);
        cx.emit(Changed);
    }

    fn moved(&mut self, cx: &mut Context<Self>) {
        self.reveal_caret(cx);
        cx.emit(Moved);
    }

    fn reveal_caret(&mut self, cx: &mut Context<Self>) {
        self.preferred_x = None;
        self.reveal = true;
        cx.notify();
    }

    fn index(&self, position: Point<Pixels>) -> usize {
        let Some(layout) = &self.layout else { return 0 };
        let index = closest_index(layout, position);
        if self.masked {
            return self
                .value()
                .char_indices()
                .nth(index / MASK.len())
                .map_or(self.value().len(), |(i, _)| i);
        }
        self.value().floor_char_boundary(index)
    }

    fn display_index(&self, byte: usize) -> usize {
        if self.masked {
            self.value()[..byte].chars().count() * MASK.len()
        } else {
            byte
        }
    }

    fn display_text(&self) -> SharedString {
        self.display
            .get_or_init(|| {
                if self.masked {
                    MASK.repeat(self.value().chars().count()).into()
                } else {
                    SharedString::new(self.value())
                }
            })
            .clone()
    }

    fn mouse_down(&mut self, event: &MouseDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        self.focus.focus(window);
        self.selecting = true;
        self.buffer.click(
            self.index(event.position),
            event.click_count,
            event.modifiers.shift,
        );
        self.moved(cx);
    }

    fn mouse_move(&mut self, event: &MouseMoveEvent, window: &mut Window, cx: &mut Context<Self>) {
        if !self.selecting || !event.dragging() || !self.focus.is_focused(window) {
            return;
        }
        let index = self.index(event.position);
        if index != self.cursor() {
            self.buffer.select(index, true);
            self.moved(cx);
        }
    }

    fn styled_text(&self) -> StyledText {
        if self.value().is_empty() {
            return StyledText::new(self.placeholder.resolve());
        }
        let text = StyledText::new(self.display_text());
        if self.selection().is_empty() && !self.composing() {
            return text;
        }
        text.with_highlights(self.highlights())
    }

    fn highlights(&self) -> impl Iterator<Item = (Range<usize>, HighlightStyle)> {
        let display =
            |range: Range<usize>| self.display_index(range.start)..self.display_index(range.end);
        let marked = self.buffer.marked.clone().map(|range| {
            (
                display(range),
                HighlightStyle {
                    underline: Some(UnderlineStyle {
                        thickness: px(1.),
                        ..Default::default()
                    }),
                    ..Default::default()
                },
            )
        });
        let selection = (display(self.selection()), selection_style());
        gpui::combine_highlights(marked, [selection])
    }

    fn scroll_to(&self, caret: Bounds<Pixels>, window: &Window) {
        let viewport = self.scroll.bounds();
        let x = (viewport.left() - caret.left()).max(px(0.))
            + (viewport.right() - caret.right()).min(px(0.));
        let y = (viewport.top() - caret.top()).max(px(0.))
            + (viewport.bottom() - caret.bottom()).min(px(0.));
        let current = self.scroll.offset();
        let max = self.scroll.max_offset();
        let next = point(
            (current.x + x).clamp(-max.width, px(0.)),
            (current.y + y).clamp(-max.height, px(0.)),
        );
        if next != current {
            self.scroll.set_offset(next);
            window.request_animation_frame();
        }
    }

    /// Render the same field without a focus target, input handler or edit actions.
    pub fn disabled_view(&self, cx: &App) -> gpui::Div {
        self.read_only_view(cx).opacity(0.5)
    }

    /// Preserve field geometry and legibility while edits are unavailable.
    pub fn read_only_view(&self, cx: &App) -> gpui::Div {
        self.frame(false, self.line_height(), cx)
            .child(div().min_w_0().truncate().child(self.styled_text()))
    }

    fn line_height(&self) -> Pixels {
        px(if self.embedded { 20. } else { 16. })
    }

    fn frame(&self, focused: bool, height: Pixels, cx: &App) -> gpui::Div {
        let theme = Theme::current();
        div()
            .w_full()
            .min_w_0()
            .text_size(px(if self.embedded { 13. } else { 12. }))
            .line_height(height)
            .text_color(if self.value().is_empty() {
                theme.muted
            } else {
                theme.strong
            })
            .when(!self.embedded, |field| {
                field
                    .font_family(if self.multiline { mono(cx) } else { SANS })
                    .when_else(
                        self.menu_search,
                        |field| field.border_b_1().px(px(10.)).py(px(6.)),
                        |field| {
                            field
                                .border_1()
                                .rounded(theme.control_radius)
                                .px_2()
                                .py(px(if self.multiline { 6. } else { 5. }))
                        },
                    )
                    .when(self.multiline || self.filled, |field| {
                        field.bg(theme.surface)
                    })
                    .border_color(if focused {
                        theme.accent
                    } else if self.multiline || self.size == FieldSize::Comfortable {
                        theme.line_strong
                    } else {
                        theme.line
                    })
            })
            .when(self.size == FieldSize::Regular, |field| {
                field.h(px(32.)).text_size(px(12.5)).py(px(7.))
            })
            .when(self.size == FieldSize::Comfortable, |field| {
                field.h(px(36.)).text_size(px(12.5)).px(px(10.)).py(px(9.))
            })
            .when(self.size == FieldSize::Medium, |field| {
                field.h(px(36.)).text_size(px(14.)).px(px(12.)).py(px(9.))
            })
            .when(self.embedded, |field| field.py(px(3.)))
            .when_some(self.leading_icon, |field, name| {
                field.flex().items_center().gap(px(8.)).child(icon(
                    name,
                    if self.size == FieldSize::Medium {
                        15.
                    } else {
                        13.
                    },
                    theme.muted,
                ))
            })
    }
}

impl Render for TextInput {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::current();

        let text = self.styled_text();
        let layout = text.layout().clone();
        self.layout = Some(layout.clone());
        let entity = cx.entity();
        let focused = self.focus.is_focused(window);
        let reveal = std::mem::take(&mut self.reveal);
        let height = self.line_height();
        self.frame(focused, height, cx)
            .track_focus(&self.focus)
            .key_context(if self.submit_on_modifier {
                keys::MODIFIED_SUBMIT
            } else {
                keys::CONTEXT
            })
            .cursor_text()
            .on_action(cx.listener(Self::edit))
            .on_action(cx.listener(Self::key))
            .on_mouse_down(MouseButton::Left, cx.listener(Self::mouse_down))
            .on_mouse_up(
                MouseButton::Left,
                cx.listener(|this, _, _, _| this.selecting = false),
            )
            .on_mouse_up_out(
                MouseButton::Left,
                cx.listener(|this, _, _, _| this.selecting = false),
            )
            .child(
                div()
                    .id("input")
                    .relative()
                    .w_full()
                    .when(self.leading_icon.is_some(), |field| {
                        field.flex_1().min_w_0()
                    })
                    .min_h(height)
                    .max_h(if self.multiline {
                        height * MAX_VISIBLE_LINES
                    } else {
                        height
                    })
                    .overflow_scroll()
                    .track_scroll(&self.scroll)
                    .when(!self.multiline || self.value().is_empty(), |field| {
                        field.whitespace_nowrap()
                    })
                    .when(!self.multiline, |field| field.flex())
                    .child(if self.multiline {
                        text.into_any_element()
                    } else {
                        // The nonshrinking run includes the caret in horizontal scroll bounds.
                        div().flex_none().pr(px(1.)).child(text).into_any_element()
                    })
                    .child(
                        canvas(
                            |_, _, _| (),
                            move |bounds, _, window, cx| {
                                let input = entity.read(cx);
                                if input.selecting {
                                    // Only an active drag may extend the selection beyond the field.
                                    let editor = entity.clone();
                                    window.on_mouse_event(
                                        move |event: &MouseMoveEvent, phase, window, cx| {
                                            if phase.capture() && editor.read(cx).selecting {
                                                editor.update(cx, |input, cx| {
                                                    input.mouse_move(event, window, cx)
                                                });
                                            }
                                        },
                                    );
                                }
                                window.handle_input(
                                    &input.focus,
                                    ElementInputHandler::new(bounds, entity.clone()),
                                    cx,
                                );
                                let paint_caret = focused && input.selection().is_empty();
                                if !reveal && !paint_caret {
                                    return;
                                }
                                if let Some(origin) =
                                    layout.position_for_index(input.display_index(input.cursor()))
                                {
                                    let caret = Bounds::new(origin, size(px(1.), height));
                                    if reveal {
                                        input.scroll_to(caret, window);
                                    }
                                    if paint_caret {
                                        let ink = px(16.);
                                        let origin =
                                            point(origin.x, origin.y + (height - ink) / 2.);
                                        window.paint_quad(fill(
                                            Bounds::new(origin, size(px(1.), ink)),
                                            theme.strong,
                                        ));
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

#[cfg(test)]
mod tests {
    use super::*;
    use gpui::{ClipboardItem, EntityInputHandler, TestAppContext, VisualContext};

    #[gpui::test]
    fn display_snapshot_survives_navigation_and_tracks_draft_and_ime_edits(
        cx: &mut TestAppContext,
    ) {
        let (input, cx) =
            cx.add_window_view(|window, cx| TextInput::prefilled("alpha", false, window, cx));
        input.update_in(cx, |field, window, cx| {
            let first = field.display_text();
            field.key(&Key::Move(Direction::Home, false), window, cx);
            assert_eq!(
                field.display_text().as_str().as_ptr(),
                first.as_str().as_ptr()
            );
            field.set_value("new", window, cx);
            assert_eq!(field.display_text(), "new");
            field.replace_and_mark_text_in_range(None, "你", None, window, cx);
            assert_eq!(field.display_text(), "new你");
            field.replace_text_in_range(None, "好", window, cx);
            assert_eq!(field.display_text(), "new好");
            field.edit(&Edit::Undo, window, cx);
            assert_eq!(field.display_text(), "new");
        });
    }

    #[gpui::test]
    fn comfortable_fields_keep_the_same_insets_while_read_only(cx: &mut TestAppContext) {
        let (input, cx) = cx.add_window_view(|window, cx| {
            TextInput::single_line("", window, cx)
                .comfortable()
                .filled()
        });
        cx.simulate_resize(size(px(420.), px(80.)));
        cx.run_until_parked();
        cx.update(|_, cx| {
            let field = input.read(cx);
            let bounds = field.scroll.bounds();
            assert_eq!(bounds.left(), px(11.));
            assert_eq!(bounds.right(), px(409.));
            assert_eq!(bounds.top(), px(10.));
            let mut readonly = field.read_only_view(cx);
            assert_eq!(readonly.style().size.height, Some(px(36.).into()));
        });
    }

    #[gpui::test]
    fn medium_search_preserves_the_icon_and_text_insets(cx: &mut TestAppContext) {
        let (input, cx) = cx.add_window_view(|window, cx| {
            TextInput::single_line("", window, cx)
                .medium()
                .leading_icon("search")
        });
        cx.simulate_resize(size(px(175.), px(80.)));
        cx.run_until_parked();
        cx.update(|_, cx| {
            let bounds = input.read(cx).scroll.bounds();
            assert_eq!(bounds.left(), px(36.));
            assert_eq!(bounds.top(), px(10.));
            assert_eq!(bounds.right(), px(162.));
        });
    }

    #[gpui::test]
    fn regular_icon_stays_outside_the_scrollable_text(cx: &mut TestAppContext) {
        let (input, cx) = cx.add_window_view(|window, cx| {
            TextInput::single_line("", window, cx)
                .regular()
                .leading_icon("globe")
        });
        cx.simulate_resize(size(px(120.), px(80.)));
        input.update_in(cx, |field, window, cx| {
            field.set_value("abcdefghijklmnop".repeat(4), window, cx)
        });
        cx.run_until_parked();
        cx.update(|_, cx| {
            let scroll = &input.read(cx).scroll;
            assert_eq!(scroll.bounds().top(), px(8.));
            assert_eq!(scroll.bounds().left(), px(30.));
            assert!(scroll.offset().x < px(0.));
        });
    }

    #[gpui::test]
    fn single_line_uses_the_compact_sans_metrics_and_scrolls_to_the_caret(cx: &mut TestAppContext) {
        let (input, cx) = cx.add_window_view(|window, cx| TextInput::single_line("", window, cx));
        cx.simulate_resize(size(px(120.), px(80.)));
        input.update_in(cx, |field, window, cx| {
            field.set_value("abcdefghijklmnop".repeat(4), window, cx)
        });
        cx.run_until_parked();
        input.update_in(cx, |_, _, cx| cx.notify());
        cx.run_until_parked();
        cx.update(|_, cx| {
            let field = input.read(cx);
            let bounds = field.scroll.bounds();
            assert_eq!(bounds.top(), px(6.));
            assert_eq!(bounds.size.height, px(16.));
            let caret = field
                .layout
                .as_ref()
                .unwrap()
                .position_for_index(field.cursor())
                .unwrap();
            assert!(field.scroll.offset().x < px(0.));
            assert!(
                caret.x >= bounds.left() && caret.x <= bounds.right(),
                "caret {caret:?}, bounds {bounds:?}"
            );
        });
    }

    #[gpui::test]
    fn composition_preserves_selection_contrast_and_marked_underline(cx: &mut TestAppContext) {
        let (input, cx) = cx.add_window_view(|window, cx| TextInput::new("", window, cx));
        input.update_in(cx, |field, window, cx| {
            field.replace_and_mark_text_in_range(None, "你🌍好", Some(1..3), window, cx);
            Theme::set_mode("dark");
            let theme = Theme::current();
            let spans = field.highlights().collect::<Vec<_>>();
            assert_eq!(spans.len(), 3);
            assert!(spans.iter().all(|(_, style)| style.underline.is_some()));
            assert_eq!(&field.value()[spans[1].0.clone()], "🌍");
            assert_eq!(spans[1].1.background_color, Some(theme.accent.into()));
            assert_eq!(spans[1].1.color, Some(theme.on_accent.into()));
            assert!(spans[0].1.background_color.is_none());
            assert!(spans[2].1.background_color.is_none());
        });
    }

    #[gpui::test]
    fn multiline_viewport_grows_through_trailing_newlines_and_caps_before_scrolling(
        cx: &mut TestAppContext,
    ) {
        let (input, cx) = cx.add_window_view(|window, cx| TextInput::embedded("", window, cx));
        for (text, height) in [
            ("x", 20.),
            ("x\n", 40.),
            ("x\n\n", 60.),
            ("1\n2\n3\n4\n5\n6\n7\n8\n9", 160.),
            ("", 20.),
        ] {
            input.update_in(cx, |field, window, cx| field.set_value(text, window, cx));
            cx.run_until_parked();
            // GPUI request_animation_frame notifies the view next frame. The test host has no display link.
            input.update_in(cx, |_, _, cx| cx.notify());
            cx.run_until_parked();
            cx.update(|_, cx| {
                let field = input.read(cx);
                assert_eq!(field.scroll.bounds().size.height, px(height), "{text:?}");
                let caret = field
                    .layout
                    .as_ref()
                    .unwrap()
                    .position_for_index(field.cursor())
                    .unwrap();
                assert!(caret.y >= field.scroll.bounds().top());
                assert!(
                    caret.y + px(20.) <= field.scroll.bounds().bottom(),
                    "{text:?}"
                );
            });
        }
    }

    #[gpui::test]
    fn password_layout_and_clipboard_do_not_expose_the_secret(cx: &mut TestAppContext) {
        cx.update(init);
        let (input, cx) = cx.add_window_view(|window, cx| TextInput::password("Key", window, cx));
        cx.focus(&input);
        cx.write_to_clipboard(ClipboardItem::new_string("a🌍字".into()));
        cx.dispatch_action(Edit::Paste);
        cx.write_to_clipboard(ClipboardItem::new_string("keep".into()));
        cx.dispatch_action(Edit::SelectAll);
        cx.dispatch_action(Edit::Copy);
        cx.dispatch_action(Edit::Cut);
        assert_eq!(cx.read_from_clipboard().unwrap().text().unwrap(), "keep");
        input.update_in(cx, |field, window, cx| {
            assert_eq!(field.value(), "a🌍字");
            assert_eq!(field.display_text(), "•••");
            assert_eq!(field.display_index(5), "••".len());
            assert!(field.text_for_range(0..4, &mut None, window, cx).is_none());
        });
    }

    #[gpui::test]
    fn mounted_hints_follow_language_without_mutating_the_draft(cx: &mut TestAppContext) {
        use harness_locales::{set_locale, tt};
        let (input, cx) = cx.add_window_view(|window, cx| {
            TextInput::single_line(
                Placeholder::Localized(|| tt("common.action.search")),
                window,
                cx,
            )
        });
        cx.run_until_parked();
        input.update_in(cx, |field, _, cx| {
            assert_eq!(field.placeholder.resolve().as_ref(), "Search");
            assert!(set_locale("ru"));
            cx.refresh_windows();
        });
        cx.run_until_parked();
        input.update_in(cx, |field, _, cx| {
            assert!(set_locale("en"));
            assert_eq!(field.layout.as_ref().unwrap().text(), "Поиск");
            assert!(field.value().is_empty());
            field.set_placeholder("HH:MM", cx);
            assert_eq!(field.placeholder.resolve().as_ref(), "HH:MM");
        });
    }
}
