use super::{
    Terminal,
    link::Link,
    mouse::{self, Action},
    screen::{self, FONT_SIZE, LINE_HEIGHT},
    stream::{self, Tab},
};
use gpui::{
    Context, Modifiers, MouseButton, MouseDownEvent, MouseMoveEvent, MouseUpEvent, Pixels, Point,
    ScrollWheelEvent, Window, div, font, prelude::*, px,
};
use harness_ui::{Theme, mono};
impl Tab {
    fn link_at(&self, position: Point<Pixels>, width: Pixels) -> Option<Link> {
        let grid = self.parser.screen();
        let offset = position - self.origin;
        if grid.mouse_protocol_mode() != vt100::MouseProtocolMode::None
            || offset.x < px(0.)
            || offset.y < px(0.)
            || offset.x >= width * f32::from(grid.size().1.get())
            || offset.y >= px(LINE_HEIGHT * f32::from(grid.size().0.get()))
        {
            return None;
        }
        let cell = mouse::locate(grid, offset, width);
        Link::at(grid, cell)
    }

    fn pointer_input(
        &mut self,
        position: Point<Pixels>,
        width: Pixels,
        action: Action,
        mods: Modifiers,
    ) {
        let offset = position - self.origin;
        let grid = self.parser.screen();
        let cell = mouse::locate(grid, offset, width);
        if let Some(data) = self.pointer.report(grid, cell, action, mods) {
            if self.input.is_some() {
                self.write(data);
            }
            return;
        }
        if grid.mouse_protocol_mode() != vt100::MouseProtocolMode::None && !mods.shift {
            return;
        }
        match action {
            Action::Down(MouseButton::Left) | Action::Move(Some(MouseButton::Left)) => {
                self.selection
                    .select(grid, offset, width, matches!(action, Action::Move(_)));
            }
            Action::Wheel(lines) if lines != 0 => {
                self.clear_selection();
                let grid = self.parser.screen_mut();
                grid.set_scrollback(grid.scrollback().saturating_add_signed(lines));
            }
            _ => {}
        }
    }
}

impl Terminal {
    pub(super) fn viewport(
        &self,
        tab: &Tab,
        theme: Theme,
        window: &Window,
        cx: &Context<Self>,
    ) -> impl IntoElement {
        let family = mono(cx);
        let system = cx.text_system();
        let width = system
            .ch_advance(system.resolve_font(&font(family)), px(FONT_SIZE))
            .unwrap_or(px(FONT_SIZE * 0.6));
        let screen = tab.parser.screen();
        let cursor = tab.info.running && self.focus.is_focused(window);
        let pane = cx.weak_entity();
        let id = tab.info.terminal_id.clone();
        div()
            .on_children_prepainted(move |bounds, _, cx| {
                let Some(rect) = bounds.first() else {
                    return;
                };
                let rows = (f32::from(rect.size.height) / LINE_HEIGHT) as u32;
                let cols = (f32::from(rect.size.width) / f32::from(width)) as u32;
                if rows == 0 || cols == 0 {
                    return;
                }
                let (rows, cols) = stream::size(rows, cols);
                let _ = pane.update(cx, |pane, cx| {
                    if let Some(tab) = pane.find(&id) {
                        tab.origin = rect.origin;
                        let old = tab.parser.screen().size();
                        tab.fit(rows, cols);
                        if old != tab.parser.screen().size() {
                            cx.notify();
                        }
                    }
                });
            })
            .id("terminal-screen")
            .flex_1()
            .min_h_0()
            .min_w_0()
            .bg(theme.surface)
            .p(px(8.))
            .overflow_hidden()
            .debug_selector(|| "terminal-screen".into())
            .track_focus(&self.focus)
            .tab_index(0)
            .when_else(
                tab.hovered.is_some(),
                |view| view.cursor_pointer(),
                |view| view.cursor_text(),
            )
            .on_hover(cx.listener(|pane, inside: &bool, _, cx| {
                if !*inside && let Some(tab) = pane.tabs.get_mut(pane.selected) {
                    tab.pressed = None;
                    if tab.hovered.take().is_some() {
                        cx.notify();
                    }
                }
            }))
            .on_any_mouse_down(
                cx.listener(move |pane, event: &MouseDownEvent, window, cx| {
                    pane.focus.focus(window);
                    if let Some(tab) = pane.tabs.get_mut(pane.selected) {
                        tab.pressed = if event.button == MouseButton::Left
                            && !event.modifiers.shift
                            && !event.first_mouse
                        {
                            tab.link_at(event.position, width)
                        } else {
                            None
                        };
                        tab.pointer_input(
                            event.position,
                            width,
                            Action::Down(event.button),
                            event.modifiers,
                        );
                        cx.notify();
                    }
                }),
            )
            .map(|mut view| {
                for button in [MouseButton::Left, MouseButton::Middle, MouseButton::Right] {
                    let release = |inside: bool| {
                        cx.listener(move |pane, event: &MouseUpEvent, _, cx| {
                            if let Some(tab) = pane.tabs.get_mut(pane.selected) {
                                if tab.pressed.is_none() && !tab.pointer.holds(event.button) {
                                    return;
                                }
                                if inside
                                    && event.button == MouseButton::Left
                                    && let Some(pressed) = tab.pressed.take()
                                    && tab.link_at(event.position, width).as_ref() == Some(&pressed)
                                    && tab.selection.text(tab.parser.screen()).is_none()
                                {
                                    cx.open_url(&pressed.address);
                                }
                                tab.pressed = None;
                                tab.pointer_input(
                                    event.position,
                                    width,
                                    Action::Up(event.button),
                                    event.modifiers,
                                );
                                cx.notify();
                            }
                        })
                    };
                    view = view
                        .on_mouse_up(button, release(true))
                        .on_mouse_up_out(button, release(false));
                }
                view
            })
            .on_mouse_move(cx.listener(move |pane, event: &MouseMoveEvent, _, cx| {
                if let Some(tab) = pane.tabs.get_mut(pane.selected) {
                    tab.pointer_input(
                        event.position,
                        width,
                        Action::Move(event.pressed_button),
                        event.modifiers,
                    );
                    let hovered = tab.link_at(event.position, width);
                    if event.pressed_button.is_some() && hovered != tab.pressed {
                        tab.pressed = None;
                    }
                    if event.pressed_button.is_some() || hovered != tab.hovered {
                        tab.hovered = hovered;
                        cx.notify();
                    }
                }
            }))
            .on_key_down(cx.listener(Self::key))
            .on_scroll_wheel(cx.listener(move |pane, event: &ScrollWheelEvent, _, cx| {
                if let Some(tab) = pane.tabs.get_mut(pane.selected) {
                    let lines = tab.pointer.scroll(
                        f32::from(event.delta.pixel_delta(px(LINE_HEIGHT)).y) / LINE_HEIGHT,
                    );
                    tab.pointer_input(event.position, width, Action::Wheel(lines), event.modifiers);
                    cx.stop_propagation();
                    cx.notify();
                }
            }))
            .child(
                div()
                    .relative()
                    .size_full()
                    .overflow_hidden()
                    .font_family(family)
                    .text_size(px(FONT_SIZE))
                    .line_height(px(LINE_HEIGHT))
                    .whitespace_nowrap()
                    .children((0..screen.size().0.get()).map(|r| {
                        div().h(px(LINE_HEIGHT)).child(screen::line(
                            screen,
                            r,
                            &tab.selection,
                            tab.hovered.as_ref(),
                            theme,
                        ))
                    }))
                    .when(cursor, |grid| {
                        grid.children(self.cursor.overlay(screen, width, theme))
                    }),
            )
    }
}
