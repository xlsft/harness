use super::{Terminal, screen::LINE_HEIGHT};
use gpui::{Animation, AnimationExt as _, AnyElement, Context, Pixels, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{Menu, Theme, icon, menu, menu_item, tooltip};
use std::time::Duration;
use vt100::{CursorStyle, Screen};

const CURSOR_PERIOD: Duration = Duration::from_millis(1200);

#[derive(Clone, Copy, Eq, PartialEq)]
enum Shape {
    Block,
    Bar,
    Underline,
}

pub(super) struct Cursor {
    shape: Shape,
    blink: bool,
}

impl Default for Cursor {
    fn default() -> Self {
        Self {
            shape: Shape::Block,
            blink: true,
        }
    }
}

impl Cursor {
    fn resolve(&self, style: CursorStyle) -> (Shape, bool) {
        match style {
            CursorStyle::Default => (self.shape, self.blink),
            CursorStyle::BlinkBlock => (Shape::Block, true),
            CursorStyle::SteadyBlock => (Shape::Block, false),
            CursorStyle::BlinkVerticalBar => (Shape::Bar, true),
            CursorStyle::SteadyVerticalBar => (Shape::Bar, false),
            CursorStyle::BlinkUnderline => (Shape::Underline, true),
            CursorStyle::SteadyUnderline => (Shape::Underline, false),
        }
    }

    pub(super) fn overlay(
        &self,
        screen: &Screen,
        width: Pixels,
        theme: Theme,
    ) -> Option<AnyElement> {
        if screen.hide_cursor() || screen.scrollback() != 0 {
            return None;
        }
        let (shape, blink) = self.resolve(screen.cursor_style());
        let (row, col) = screen.cursor_position();
        let col = col.min(screen.size().1.get() - 1);
        let cell = screen.cell(row, col)?;
        let w = if cell.is_wide() { width * 2. } else { width };
        let view = div()
            .absolute()
            .left(width * f32::from(col))
            .top(px(LINE_HEIGHT * f32::from(row)))
            .w(w)
            .h(px(LINE_HEIGHT))
            .text_color(theme.surface);
        let view = match shape {
            Shape::Block => view.bg(theme.strong).child(cell.contents().to_owned()),
            Shape::Bar => view.w(px(1.)).bg(theme.strong),
            Shape::Underline => view.border_b_2().border_color(theme.strong),
        };
        Some(if blink {
            view.with_animation(
                "terminal-cursor",
                Animation::new(CURSOR_PERIOD).repeat(),
                |view, p| view.opacity(if p < 0.5 { 1. } else { 0. }),
            )
            .into_any_element()
        } else {
            view.into_any_element()
        })
    }

    pub(super) fn menu(&self, theme: Theme, cx: &Context<Terminal>) -> Menu {
        let entries = [
            (Shape::Block, tt("terminal.cursor.block")),
            (Shape::Bar, tt("terminal.cursor.bar")),
            (Shape::Underline, tt("terminal.cursor.underline")),
        ];
        menu(
            "terminal-settings",
            div()
                .id("cursor-options")
                .p_1()
                .tooltip(tooltip(tt("terminal.settings.title")))
                .child(icon("settings", 14., theme.muted)),
            theme,
        )
        .items(
            entries
                .into_iter()
                .enumerate()
                .map(|(index, (shape, label))| {
                    let item = menu_item(label).selected(shape == self.shape);
                    let item = if index == 0 {
                        item.section(tt("terminal.cursor.style"))
                    } else {
                        item
                    };
                    item.on_click(cx.listener(move |pane, _, window, cx| {
                        pane.cursor.shape = shape;
                        pane.focus.focus(window);
                        cx.notify();
                    }))
                }),
        )
        .item(
            menu_item(tt("terminal.cursor.blink"))
                .selected(self.blink)
                .on_click(cx.listener(|pane, _, window, cx| {
                    pane.cursor.blink = !pane.cursor.blink;
                    pane.focus.focus(window);
                    cx.notify();
                })),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_cursor_style_is_temporary() {
        let cursor = Cursor {
            shape: Shape::Bar,
            blink: false,
        };
        let mut parser = vt100::Parser::default();
        parser.process(b"\x1b[3 q");
        assert!(cursor.resolve(parser.screen().cursor_style()) == (Shape::Underline, true));
        parser.process(b"\x1b[0 q");
        assert!(cursor.resolve(parser.screen().cursor_style()) == (Shape::Bar, false));
    }
}
