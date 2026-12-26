//! Window-local session history, search and account controls.

mod account;
mod groups;
mod history;
mod tree;

use std::collections::HashSet;

use gpui::{
    Context, Div, ElementId, Entity, Focusable, KeyDownEvent, Stateful, Subscription, Window, div,
    prelude::*, px,
};
use harness_input::{Changed, TextInput};
use harness_locales::tt;
use harness_ui::{
    SANS, Theme, column, icon, icon_button, primary_shortcut, row, tooltip, wordmark,
};

use super::Shell;
use account::Menu;
use groups::Grouping;

#[derive(Default)]
pub(super) struct Sidebar {
    grouping: Grouping,
    closed: HashSet<String>,
    folded: HashSet<String>,
    expanded: HashSet<String>,
    search: Option<(Entity<TextInput>, Subscription)>,
    menu: Option<Menu>,
}

fn item(id: impl Into<ElementId>, theme: Theme) -> Stateful<Div> {
    row()
        .id(id)
        .h(px(28.))
        .flex_none()
        .px(px(9.))
        .gap(px(9.))
        .rounded(px(6.))
        .overflow_hidden()
        .whitespace_nowrap()
        .text_size(px(12.5))
        .text_color(theme.text)
}

fn interactive(view: Stateful<Div>, theme: Theme) -> Stateful<Div> {
    view.cursor_pointer()
        .tab_index(0)
        .hover(|s| s.bg(theme.hover))
        .active(|s| s.bg(theme.raised))
        .focus(|s| s.bg(theme.raised).text_color(theme.strong))
}

impl Sidebar {
    pub(super) fn close_overlays(&mut self) {
        self.search = None;
        self.menu = None;
    }
}

impl Shell {
    fn search_sessions(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.sidebar_visible(window) {
            self.toggle_sidebar(window, cx);
        }
        let (field, _) = self.sidebar.search.get_or_insert_with(|| {
            let input = cx.new(|cx| TextInput::single_line(tt("Search"), window, cx));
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
        if self.sidebar.menu.take().is_none() && self.sidebar.search.take().is_none() {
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
                    icon_button("close-search", "x", tt("Dismiss"), theme).on_click(cx.listener(
                        |this, _, _, cx| {
                            this.sidebar.search = None;
                            cx.notify();
                        },
                    )),
                )
        } else {
            brand
                .justify_between()
                .child(wordmark(76., theme.strong))
                .child(
                    icon_button("search", "search", tt("Search"), theme).on_click(
                        cx.listener(|this, _, window, cx| this.search_sessions(window, cx)),
                    ),
                )
        };
        let create = item("new", theme)
            .debug_selector(|| "sidebar-new".into())
            .text_color(theme.strong)
            .child(icon("plus", 15., theme.strong))
            .child(div().flex_1().child(tt("New session")))
            .child(primary_shortcut("N", theme));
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
                    .children(
                        [
                            ("copy", tt("Artifacts")),
                            ("clock", tt("Scheduled")),
                            ("sliders", tt("Extensions")),
                            ("more", tt("More")),
                        ]
                        .map(|(name, label)| {
                            item(name, theme)
                                .child(icon(name, 15., theme.text))
                                .child(div().flex_1().child(label))
                                .when(name == "more", |view| {
                                    view.child(icon("right", 11., theme.muted))
                                })
                                .tooltip(tooltip(tt(
                                    "This feature is not available in this build.",
                                )))
                        }),
                    ),
            )
    }
}
