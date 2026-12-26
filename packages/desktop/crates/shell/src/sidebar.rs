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

use gpui::{Context, Div, Focusable, KeyDownEvent, Window, div, prelude::*, px};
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
    archive_preview: Option<(String, usize)>,
    context_menu: Option<String>,
    rename: Option<actions::Rename>,
}

impl Sidebar {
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
            .children(self.project_dialog(theme, cx))
    }

    fn shortcuts(&self, theme: Theme, cx: &mut Context<Self>) -> Div {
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
                icon_button("search", "search", tt("common.action.search"), theme).on_click(
                    cx.listener(|this, _, window, cx| {
                        this.open_search(crate::search::Scope::All, window, cx)
                    }),
                ),
            );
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
