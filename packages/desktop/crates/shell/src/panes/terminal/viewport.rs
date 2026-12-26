use super::{
    Terminal,
    screen::{self, FONT_SIZE, LINE_HEIGHT},
    stream::{self, Tab},
};
use gpui::{
    Context, MouseButton, MouseDownEvent, MouseMoveEvent, ScrollWheelEvent, Window, div, font,
    prelude::*, px,
};
use harness_ui::{Theme, mono};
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
            .track_focus(&self.focus)
            .tab_index(0)
            .cursor_text()
            .on_mouse_down(
                MouseButton::Left,
                cx.listener(move |pane, event: &MouseDownEvent, window, cx| {
                    pane.focus.focus(window);
                    if let Some(tab) = pane.tabs.get_mut(pane.selected) {
                        tab.selection.select(
                            tab.parser.screen(),
                            event.position - tab.origin,
                            width,
                            false,
                        );
                        cx.notify();
                    }
                }),
            )
            .on_mouse_move(cx.listener(move |pane, event: &MouseMoveEvent, _, cx| {
                if event.pressed_button == Some(MouseButton::Left)
                    && let Some(tab) = pane.tabs.get_mut(pane.selected)
                {
                    tab.selection.select(
                        tab.parser.screen(),
                        event.position - tab.origin,
                        width,
                        true,
                    );
                    cx.notify();
                }
            }))
            .on_key_down(cx.listener(Self::key))
            .on_scroll_wheel(cx.listener(|pane, event: &ScrollWheelEvent, _, cx| {
                if let Some(tab) = pane.tabs.get_mut(pane.selected) {
                    tab.selection = Default::default();
                    let grid = tab.parser.screen_mut();
                    let amount =
                        f32::from(event.delta.pixel_delta(px(LINE_HEIGHT)).y) / LINE_HEIGHT;
                    grid.set_scrollback(
                        grid.scrollback()
                            .saturating_add_signed(amount.round() as isize),
                    );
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
                            theme,
                        ))
                    }))
                    .when(cursor, |grid| {
                        grid.children(self.cursor.overlay(screen, width, theme))
                    }),
            )
    }
}
