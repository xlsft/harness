use super::{Screen, Shell, composer_view::key_hint, resource::Resource};
use gpui::{App, Context, Div, Focusable, KeyDownEvent, MouseButton, Window, div, prelude::*, px};
use harness_input::{Direction, Key};
use harness_locales::tt;
use harness_ui::{Theme, column, group_action, keycap, list_row, row};
use harness_wire::harness::agent::v1::{
    ListSlashCommandsRequest, ListSlashCommandsResponse, SlashCommand,
};
use harness_workspace::slash::{kind, matches, token};

const LIMIT: usize = 8;

#[derive(Default)]
pub(super) struct Menu {
    target: Option<ListSlashCommandsRequest>,
    catalog: Resource<ListSlashCommandsResponse>,
    query: String,
    selected: usize,
    options: Vec<SlashCommand>,
}

impl Menu {
    pub(super) fn waiting(&self) -> bool {
        !self.query.is_empty() && self.target.is_none()
    }

    fn filter(&mut self) {
        self.options.clear();
        let (Some(catalog), Some(target)) = (self.catalog.data(), self.target.as_ref()) else {
            return;
        };
        self.options.extend(
            matches(
                &catalog.commands,
                &self.query,
                !target.session_id.is_empty(),
            )
            .into_iter()
            .take(LIMIT)
            .cloned(),
        );
    }

    fn navigate(&mut self, down: bool, count: usize) {
        self.selected = (self.selected + if down { 1 } else { count - 1 }) % count;
    }
}

impl Shell {
    fn slash_token<'a>(&self, cx: &'a App) -> Option<&'a str> {
        let input = self.editor.read(cx);
        if input.composing()
            || !input.selection().is_empty()
            || input.cursor() != input.value().len()
        {
            return None;
        }
        token(input.value())
    }

    pub(super) fn refresh_slash(&mut self, cx: &mut Context<Self>) {
        cx.notify();
        let Some(query) = self.slash_token(cx).map(str::to_owned) else {
            self.slash = Menu::default();
            return;
        };
        self.slash.options.clear();
        self.slash.selected = 0;
        self.slash.query = query;
        if !matches!(self.screen, Screen::Sessions)
            || self.selected.is_some() && self.active.is_none()
        {
            self.slash.target = None;
            self.slash.catalog.clear();
            return;
        }
        let target = ListSlashCommandsRequest {
            session_id: self.selected.clone().unwrap_or_default(),
            cwd: if self.selected.is_none() {
                self.folder.path().to_owned()
            } else {
                String::new()
            },
        };
        if self.slash.target.as_ref() == Some(&target) && self.slash.catalog.error().is_none() {
            self.slash.filter();
            return;
        }
        self.slash.target = Some(target.clone());
        let service = self.service();
        self.slash.catalog.load_then(
            cx,
            |this| &mut this.slash.catalog,
            async move { service.list_slash_commands(target).await },
            |this, _| this.slash.filter(),
        );
    }

    fn pick_slash(&mut self, name: Option<&str>, window: &mut Window, cx: &mut Context<Self>) {
        if self.slash_token(cx) != Some(&self.slash.query) {
            return;
        }
        self.editor.update(cx, |input, cx| {
            let len = input.value().len();
            if let Some(name) = name {
                input.replace(0..len, &format!("/{name} "), cx);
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
            let name = command.name.clone();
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
        if let Some(error) = self.slash.catalog.error() {
            return Some(
                div()
                    .text_color(theme.bad)
                    .truncate()
                    .child(error.to_owned()),
            );
        }
        let rows = &self.slash.options;
        self.slash.catalog.data()?;
        Some(
            column()
                .w_full()
                .p(px(4.))
                .bg(theme.hover)
                .rounded(px(10.))
                .border_1()
                .border_color(theme.line_strong)
                .children(rows.iter().enumerate().map(|(index, command)| {
                    let name = command.name.clone();
                    let detail = [command.argument_hint.as_str(), command.description.as_str()]
                        .into_iter()
                        .filter(|s| !s.is_empty())
                        .collect::<Vec<_>>()
                        .join(" · ");
                    group_action(list_row(("slash", index), theme), theme)
                        .when(index == self.slash.selected, |view| view.bg(theme.raised))
                        .child(
                            div()
                                .w(px(140.))
                                .flex_none()
                                .truncate()
                                .text_color(theme.strong)
                                .child(format!("/{name}")),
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
                                .child(kind(command)),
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
                                    .is_some_and(|cmd| cmd.name == name)
                                {
                                    this.pick_slash(Some(&name), window, cx);
                                }
                            }),
                        )
                }))
                .child(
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
