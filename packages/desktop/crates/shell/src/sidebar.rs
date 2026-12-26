//! Window-local session history, search and account controls.

mod account;
mod actions;
mod fork;
mod group;
mod groups;
mod history;
mod projects;
mod tree;

use std::collections::HashSet;

use gpui::{
    Context, Div, Entity, Focusable, KeyDownEvent, Subscription, Window, div, prelude::*, px,
};
use harness_input::{Changed, Placeholder, TextInput};
use harness_locales::tt;
use harness_ui::{
    MenuAnchor, SANS, Theme, column, icon, icon_button, list_action as interactive,
    list_row as item, menu, primary_shortcut, row, wordmark,
};

use super::{Shell, panes::Pane};
pub(super) use actions::Location;
use groups::Grouping;

/// Resolve a local or remote session folder name on either path convention.
pub(super) fn basename(path: &str) -> &str {
    path.rsplit(['/', '\\'])
        .find(|s| !s.is_empty())
        .unwrap_or(path)
}

#[derive(Default)]
pub(super) struct Sidebar {
    grouping: Grouping,
    pins: HashSet<String>,
    pub(super) projects: projects::Projects,
    closed: HashSet<String>,
    folded: HashSet<String>,
    expanded: HashSet<String>,
    search: Option<(Entity<TextInput>, Subscription)>,
    archive_preview: Option<(String, usize)>,
    context_menu: Option<String>,
    rename: Option<actions::Rename>,
}

impl Sidebar {
    pub(super) fn close_overlays(&mut self) {
        self.context_menu = None;
        self.rename = None;
        self.search = None;
    }
}

impl Shell {
    fn search_sessions(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.sidebar_visible(window) {
            self.toggle_sidebar(window, cx);
        }
        let (field, _) = self.sidebar.search.get_or_insert_with(|| {
            let input = cx.new(|cx| {
                TextInput::single_line(
                    Placeholder::Localized(|| tt("common.action.search")),
                    window,
                    cx,
                )
            });
            let changed = cx.subscribe(&input, |_, _, _: &Changed, cx| cx.notify());
            (input, changed)
        });
        field.read(cx).focus_handle(cx).focus(window);
        cx.notify();
    }

    pub(super) fn sidebar_key(
        &mut self,
        event: &KeyDownEvent,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> bool {
        let key = &event.keystroke;
        if key.modifiers.secondary() && key.modifiers.number_of_modifiers() == 1 {
            match key.key.as_str() {
                "n" => {
                    self.new_session(window, cx);
                }
                "f" => self.search_sessions(window, cx),
                _ => return false,
            }
            return true;
        }
        if key.key != "escape" {
            return false;
        }
        if self.sidebar.rename.take().is_none() && self.sidebar.search.take().is_none() {
            return false;
        }
        if self.active.is_some() {
            self.editor.read(cx).focus_handle(cx).focus(window);
        }
        cx.notify();
        true
    }

    pub(super) fn sidebar(&self, theme: Theme, _: &mut Window, cx: &mut Context<Self>) -> Div {
        column()
            .debug_selector(|| "sidebar".into())
            .h_full()
            .min_h_0()
            .bg(theme.ground)
            .font_family(SANS)
            .border_r_1()
            .border_color(theme.divider)
            .child(self.shortcuts(theme, cx))
            .child(self.history(theme, cx))
            .child(self.account(theme, cx))
    }

    fn shortcuts(&self, theme: Theme, cx: &mut Context<Self>) -> Div {
        let brand = row()
            .flex_none()
            .h(px(36.))
            .pl(px(14.))
            .pr(px(12.))
            .gap(px(2.));
        let brand = if let Some((input, _)) = &self.sidebar.search {
            brand
                .child(div().flex_1().min_w_0().child(input.clone()))
                .child(
                    icon_button("close-search", "x", tt("common.action.dismiss"), theme).on_click(
                        cx.listener(|this, _, _, cx| {
                            this.sidebar.search = None;
                            cx.notify();
                        }),
                    ),
                )
        } else {
            brand
                .justify_between()
                .child(wordmark(125., theme.strong))
                .child(
                    icon_button("search", "search", tt("common.action.search"), theme).on_click(
                        cx.listener(|this, _, window, cx| this.search_sessions(window, cx)),
                    ),
                )
        };
        let create = item("new", theme)
            .debug_selector(|| "sidebar-new".into())
            .text_color(theme.strong)
            .child(icon("plus", 15., theme.strong))
            .child(div().flex_1().child(tt("session.action.create")))
            .child(primary_shortcut("N", theme));
        let shortcuts = [Pane::Artifacts, Pane::Scheduled, Pane::Extensions];
        let more = item("sidebar-more", theme)
            .w_full()
            .child(icon("more", 15., theme.text))
            .child(div().flex_1().child(tt("common.action.more")))
            .child(icon("right", 11., theme.muted));
        column()
            .flex_none()
            .border_b_1()
            .border_color(theme.line)
            .child(brand)
            .child(
                column()
                    .px(px(5.))
                    .pb(px(6.))
                    .child(if self.busy() {
                        create.text_color(theme.muted)
                    } else {
                        interactive(create, theme).on_click(cx.listener(|this, _, window, cx| {
                            this.new_session(window, cx);
                        }))
                    })
                    .children(shortcuts.iter().copied().map(|pane| {
                        interactive(item(("shortcut", pane as usize), theme), theme)
                            .debug_selector(move || format!("shortcut-{pane:?}"))
                            .when(self.panes.active() == Some(pane), |row| {
                                row.bg(theme.raised)
                            })
                            .child(icon(pane.icon(), 15., theme.text))
                            .child(div().flex_1().child(pane.title()))
                            .on_click(cx.listener(move |this, _, window, cx| {
                                this.toggle_pane(pane, window, cx)
                            }))
                    }))
                    .child(
                        menu("sidebar-more-menu", more, theme)
                            .anchor(MenuAnchor::BottomLeft)
                            .items(
                                Pane::ALL
                                    .iter()
                                    .copied()
                                    .filter(|pane| !pane.session() && !shortcuts.contains(pane))
                                    .map(|pane| self.pane_item(pane, cx)),
                            ),
                    ),
            )
    }
}

#[cfg(test)]
mod tests {
    use super::basename;

    #[test]
    fn folder_names_preserve_roots_and_accept_remote_separators() {
        assert_eq!(basename("/"), "/");
        assert_eq!(basename("/work/app/"), "app");
        assert_eq!(basename(r"C:\work\app"), "app");
    }
}
