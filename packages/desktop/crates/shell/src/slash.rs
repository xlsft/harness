mod actions;
pub(super) use actions::Actions;
mod catalog;
use super::{Shell, composer_view::key_hint};
use catalog::{Catalog, Choice, Target};
use gpui::{App, Context, Div, Focusable, KeyDownEvent, MouseButton, Window, div, prelude::*, px};
use harness_input::{Direction, Key};
use harness_locales::tt;
use harness_ui::{Theme, column, group_action, keycap, list_row, row};
use harness_workspace::slash::{mention, token};
const LIMIT: usize = 8;
#[derive(Default)]
pub(super) struct Menu {
    target: Option<Target>,
    catalog: Catalog,
    query: String,
    selected: usize,
    options: Vec<Choice>,
}

impl Menu {
    fn navigate(&mut self, down: bool, count: usize) {
        self.selected = (self.selected + if down { 1 } else { count - 1 }) % count;
    }
}

impl Shell {
    fn slash_token<'a>(&self, cx: &'a App) -> Option<&'a str> {
        let input = self.editor.read(cx);
        if !self.drafts.mode.normal()
            || input.composing()
            || !input.selection().is_empty()
            || input.cursor() != input.value().len()
        {
            return None;
        }
        token(input.value()).or_else(|| mention(input.value()))
    }

    fn pick_slash(&mut self, name: Option<&str>, window: &mut Window, cx: &mut Context<Self>) {
        if self.slash_token(cx) != Some(&self.slash.query) {
            return;
        }
        if self.suggestions_changed() {
            return;
        }
        if name.is_some() && self.slash.options.get(self.slash.selected) == Some(&Choice::Browse) {
            self.select_folder(cx);
            return;
        }
        self.editor.update(cx, |input, cx| {
            let len = input.value().len();
            if let Some(name) = name {
                let start = if name.starts_with('/') {
                    0
                } else {
                    len - self.slash.query.len()
                };
                input.replace(start..len, &format!("{name} "), cx);
            } else {
                input.replace(len - self.slash.query.len()..len, "", cx);
            }
            input.focus_handle(cx).focus(window);
        });
    }

    pub(super) fn slash_action(
        &mut self,
        action: &Key,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let direction = match action {
            Key::Move(Direction::Up, false) => Some(false),
            Key::Move(Direction::Down, false) => Some(true),
            Key::Submit => None,
            _ => return,
        };
        if !self.editor.read(cx).focus_handle(cx).is_focused(window)
            || self.slash_token(cx) != Some(&self.slash.query)
        {
            return;
        }
        let options = &self.slash.options;
        let Some(command) = options.get(self.slash.selected) else {
            return;
        };
        if let Some(down) = direction {
            self.slash.navigate(down, options.len());
            cx.notify();
        } else {
            let name = command.text();
            self.pick_slash(Some(&name), window, cx);
        }
        cx.stop_propagation();
    }

    pub(super) fn slash_key(
        &mut self,
        event: &KeyDownEvent,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if !self.editor.read(cx).focus_handle(cx).is_focused(window)
            || event.keystroke.modifiers.number_of_modifiers() > 0
            || self.slash_token(cx) != Some(&self.slash.query)
        {
            return;
        }
        match event.keystroke.key.as_str() {
            "tab" => return self.slash_action(&Key::Submit, window, cx),
            "escape" => self.pick_slash(None, window, cx),
            _ => return,
        }
        cx.stop_propagation();
    }

    pub(super) fn slash_menu(&self, theme: Theme, cx: &mut Context<Self>) -> Option<Div> {
        if self.slash_token(cx) != Some(&self.slash.query) {
            return None;
        }
        if self.slash.options.is_empty()
            && let Some(error) = self.slash.error()
        {
            return Some(
                div()
                    .text_color(theme.bad)
                    .truncate()
                    .child(error.to_owned()),
            );
        }
        let rows = &self.slash.options;
        if self.slash.target.is_none() || rows.is_empty() && self.slash.loading() {
            return None;
        }
        Some(
            column()
                .w_full()
                .p(px(4.))
                .bg(theme.hover)
                .rounded(px(10.))
                .border_1()
                .border_color(theme.line_strong)
                .children(rows.iter().enumerate().map(|(index, command)| {
                    let name = command.text();
                    let detail = command.detail();
                    group_action(list_row(("slash", index), theme), theme)
                        .when(index == self.slash.selected, |view| view.bg(theme.raised))
                        .when_some(command.icon(), |view, glyph| {
                            view.child(harness_ui::icon(glyph, 14., theme.muted))
                        })
                        .child(
                            div()
                                .w(px(140.))
                                .flex_none()
                                .truncate()
                                .text_color(theme.strong)
                                .child(command.label()),
                        )
                        .child(
                            div()
                                .flex_1()
                                .truncate()
                                .text_color(theme.muted)
                                .child(detail),
                        )
                        .child(
                            div()
                                .text_size(px(11.))
                                .text_color(theme.muted)
                                .child(command.tag()),
                        )
                        .on_hover(cx.listener(move |this, hovered, _, cx| {
                            if *hovered
                                && index < this.slash.options.len()
                                && index != this.slash.selected
                            {
                                this.slash.selected = index;
                                cx.notify();
                            }
                        }))
                        .on_mouse_down(
                            MouseButton::Left,
                            cx.listener(move |this, _, window, cx| {
                                window.prevent_default();
                                if this
                                    .slash
                                    .options
                                    .get(index)
                                    .is_some_and(|cmd| cmd.text() == name)
                                {
                                    this.slash.selected = index;
                                    this.pick_slash(Some(&name), window, cx);
                                }
                            }),
                        )
                }))
                .when(self.slash.query.starts_with('/'), |view| {
                    view.child(
                        row()
                            .gap(px(14.))
                            .px(px(10.))
                            .py(px(5.))
                            .border_t_1()
                            .border_color(theme.line)
                            .text_size(px(11.))
                            .text_color(theme.muted)
                            .child(key_hint(
                                row()
                                    .gap(px(2.))
                                    .child(keycap("↑", theme))
                                    .child(keycap("↓", theme)),
                                tt("common.shortcut.navigate"),
                            ))
                            .child(key_hint(keycap("↵", theme), tt("common.shortcut.select")))
                            .child(key_hint(keycap("Esc", theme), tt("common.shortcut.close"))),
                    )
                })
                .when(rows.is_empty(), |view| {
                    view.child(
                        div()
                            .px(px(10.))
                            .py(px(6.))
                            .text_size(px(12.5))
                            .text_color(theme.muted)
                            .child(tt("common.search.noResults")),
                    )
                }),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn selection_wraps_within_visible_commands() {
        let mut menu = Menu::default();
        menu.navigate(false, LIMIT);
        assert_eq!(menu.selected, LIMIT - 1);
        menu.navigate(true, LIMIT);
        assert_eq!(menu.selected, 0);
        menu.navigate(false, 1);
        assert_eq!(menu.selected, 0);
    }
}
