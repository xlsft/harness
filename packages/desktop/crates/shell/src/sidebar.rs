//! Window-local session history, search and account controls.

mod account;
mod actions;
mod drag;
mod export;
mod fork;
mod group;
mod groups;
mod history;
mod index;
mod order;
mod projects;
mod tree;

use std::collections::HashSet;

use gpui::{Context, Div, Focusable, KeyDownEvent, Window, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{
    MenuAnchor, SANS, Theme, column, icon, icon_button, list_action as interactive,
    list_row as item, menu, menu_item, primary_shortcut, row, wordmark,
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

enum ContextMenu {
    Group(String),
    Session(String),
}

#[derive(Default)]
pub(super) struct Sidebar {
    accounts: Option<account::Accounts>,
    grouping: Grouping,
    history: index::History,
    order: order::Order,
    export: export::Export,
    pins: HashSet<String>,
    pub(super) projects: projects::Projects,
    closed: HashSet<String>,
    folded: HashSet<String>,
    expanded: HashSet<String>,
    archive_preview: Option<(String, usize)>,
    context_menu: Option<ContextMenu>,
    rename: Option<actions::Rename>,
}

impl Sidebar {
    pub(super) fn disconnect(&mut self) {
        self.accounts = None;
        self.close_overlays();
        self.select_account(None);
        self.history = Default::default();
        self.projects = Default::default();
        self.export = Default::default();
        self.archive_preview = None;
    }

    pub(super) fn close_overlays(&mut self) {
        self.context_menu = None;
        self.rename = None;
    }
}

impl Shell {
    pub(super) fn sidebar_key(
        &mut self,
        event: &KeyDownEvent,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> bool {
        if self.sidebar.projects.editing() {
            return true;
        }
        let key = &event.keystroke;
        if key.modifiers.secondary() && key.modifiers.number_of_modifiers() == 1 && key.key == "n" {
            self.new_session(window, cx);
            return true;
        }
        if key.key != "escape" || self.sidebar.rename.take().is_none() {
            return false;
        }
        if self.active.is_some() {
            self.editor.read(cx).focus_handle(cx).focus(window);
        }
        cx.notify();
        true
    }

    pub(super) fn sidebar(&self, _: &mut Window, cx: &mut Context<Self>) -> Div {
        let theme = Theme::current();

        column()
            .debug_selector(|| "sidebar".into())
            .h_full()
            .min_h_0()
            .bg(theme.ground)
            .font_family(SANS)
            .border_r_1()
            .border_color(theme.divider)
            .child(self.shortcuts(cx))
            .child(self.history(cx))
            .child(self.account(cx))
            .children(self.project_dialog(cx))
    }

    fn more_menu(&self, cx: &Context<Self>) -> harness_ui::Menu {
        let theme = Theme::current();
        let pages = [
            (Pane::Inbox, "chat", false),
            (Pane::Issues, "tasks", true),
            (Pane::Knowledge, "page", true),
        ];
        let current = self.current_destination();
        let trigger = item("sidebar-more")
            .debug_selector(|| "sidebar-more".into())
            .w_full()
            .when(
                pages.iter().any(|(pane, _, _)| Some(*pane) == current),
                |row| row.bg(theme.raised),
            )
            .child(icon("more", 15., theme.text))
            .child(div().flex_1().child(tt("common.action.more")))
            .child(icon("right", 11., theme.muted));
        menu("sidebar-more-menu", trigger)
            .anchor(MenuAnchor::RightStart)
            .items(pages.into_iter().map(|(pane, glyph, beta)| {
                let action = menu_item(pane.title()).icon(glyph);
                let action = if beta {
                    action.badge(tt("common.label.beta"))
                } else {
                    action
                };
                action
                    .current(current == Some(pane))
                    .disabled(!self.pane_available(pane))
                    .on_click(
                        cx.listener(move |this, _, window, cx| this.open_pane(pane, window, cx)),
                    )
            }))
    }

    fn shortcuts(&self, cx: &mut Context<Self>) -> Div {
        let theme = Theme::current();

        let brand = row()
            .flex_none()
            .h(px(36.))
            .pl(px(14.))
            .pr(px(12.))
            .gap(px(2.));
        let brand = brand
            .justify_between()
            .child(wordmark(125., theme.strong))
            .child(
                icon_button("search", "search", tt("common.action.search")).on_click(cx.listener(
                    |this, _, window, cx| this.open_search(crate::search::Scope::All, window, cx),
                )),
            );
        let create = item("new")
            .debug_selector(|| "sidebar-new".into())
            .text_color(theme.strong)
            .child(icon("plus", 15., theme.strong))
            .child(div().flex_1().child(tt("session.action.create")))
            .child(primary_shortcut("N"));
        let shortcuts = [Pane::Artifacts, Pane::Scheduled, Pane::Extensions];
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
                        interactive(create).on_click(cx.listener(|this, _, window, cx| {
                            this.new_session(window, cx);
                        }))
                    })
                    .children(shortcuts.iter().copied().map(|pane| {
                        interactive(item(("shortcut", pane as usize)))
                            .debug_selector(move || format!("shortcut-{pane:?}"))
                            .when(self.current_destination() == Some(pane), |row| {
                                row.bg(theme.raised)
                            })
                            .child(icon(pane.icon(), 15., theme.text))
                            .child(div().flex_1().child(pane.title()))
                            .on_click(cx.listener(move |this, _, window, cx| {
                                this.toggle_pane(pane, window, cx)
                            }))
                    }))
                    .child(self.more_menu(cx)),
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
