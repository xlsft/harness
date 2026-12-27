//! A single preview follows tree selection. Pinned tabs keep their position.
use std::path::Path;

use gpui::{ClickEvent, Context, Div, Stateful, prelude::*, px};
use harness_locales::tt;
use harness_ui::{icon_button, menu_item, pane, row};

use super::Files;
use crate::panes::Pane;

#[derive(Default)]
pub(super) struct Tabs {
    pub paths: Vec<String>,
    menu: pane::TabMenu<String>,
}

impl Tabs {
    pub fn open(&mut self, path: &str) {
        if self.paths.iter().any(|id| id == path) {
            return;
        }
        if let Some(preview) = self.paths.iter_mut().find(|path| !self.menu.pinned(path)) {
            path.clone_into(preview);
        } else {
            self.paths.push(path.to_owned());
        }
    }

    pub fn pin(&mut self, path: String, pinned: bool) {
        if self.paths.contains(&path) {
            self.menu.set_pinned(path, pinned);
        }
    }

    fn close(&mut self, paths: &[String], selected: Option<&String>) -> Option<String> {
        let retained = selected.filter(|id| !paths.contains(id));
        let next = selected
            .and_then(|selected| self.paths.iter().position(|id| id == selected))
            .and_then(|index| {
                self.paths[index + 1..]
                    .iter()
                    .find(|id| !paths.contains(id))
            })
            .cloned();
        self.paths.retain(|path| !paths.contains(path));
        retained
            .cloned()
            .or(next)
            .or_else(|| self.paths.last().cloned())
    }
}

impl Files {
    fn close_tabs(&mut self, paths: &[String], cx: &mut Context<Self>) {
        let next = self.tabs.close(paths, self.selected.as_ref());
        match next {
            Some(path) if self.selected.as_ref() != Some(&path) => self.read(path, cx),
            Some(_) => cx.notify(),
            None => self.close(cx),
        }
    }

    pub(super) fn header(&mut self, cx: &Context<Self>) -> Stateful<Div> {
        let ordered = self.tabs.menu.order(self.tabs.paths.iter().cloned());
        let scroll = self.tabs.menu.reveal(&ordered, self.selected.as_ref());
        let tabs = ordered.iter().enumerate().map(|(index, path)| {
            let selected = self.selected.as_ref() == Some(path);
            let name = Path::new(path)
                .file_name()
                .and_then(|name| name.to_str())
                .unwrap_or(path);
            let target = path.clone();
            let trigger = pane::tab(("file-tab", index), name.to_owned(), selected)
                .debug_selector(move || format!("file-tab-{index}"))
                .when(!self.tabs.menu.pinned(path), |view| view.italic())
                .on_click(cx.listener(move |this, event: &ClickEvent, _, cx| {
                    if event.click_count() == 2 {
                        this.tabs.pin(target.clone(), true);
                        cx.notify();
                    }
                }));
            let trigger = self.tabs.menu.activate(
                trigger,
                path.clone(),
                &ordered,
                cx,
                cx.listener(|this, path, _, cx| {
                    if this.selected.as_ref() != Some(path) && this.tabs.paths.contains(path) {
                        this.read(path.clone(), cx);
                    }
                }),
            );
            let target = path.clone();
            let trigger = self.tabs.menu.closable(
                trigger,
                selected,
                false,
                cx.listener(move |this, _, _, cx| {
                    this.close_tabs(std::slice::from_ref(&target), cx)
                }),
            );
            self.tabs.menu.menu(
                ("file-tab-menu", index),
                trigger,
                path.clone(),
                &ordered,
                cx.listener(
                    |this, command: &pane::TabCommand<String>, _, cx| match command {
                        pane::TabCommand::Pin(path, pinned) => {
                            this.tabs.pin(path.clone(), *pinned);
                            cx.notify();
                        }
                        pane::TabCommand::Close(paths) => this.close_tabs(paths, cx),
                        pane::TabCommand::Duplicate(_) => {}
                    },
                ),
            )
        });
        let settings = pane::workspace_menu("file-settings", tt("files.settings.title"))
            .item(
                menu_item(tt("files.tree.show"))
                    .selected(self.show_tree)
                    .on_click(cx.listener(|this, _, _, cx| this.toggle_tree(cx))),
            )
            .item(
                menu_item(tt("files.tree.showIgnored"))
                    .selected(self.ignored)
                    .on_click(cx.listener(|this, _, _, cx| {
                        this.ignored = !this.ignored;
                        for path in this.expanded.keys().cloned().collect::<Vec<_>>() {
                            this.list(path, cx);
                        }
                        cx.notify();
                    })),
            )
            .separator()
            .item(
                menu_item(tt("files.settings.wrap"))
                    .selected(self.nav.wrapped.is_some())
                    .on_click(cx.listener(|this, _, _, cx| {
                        this.nav.toggle_wrap(this.lines.len());
                        cx.notify();
                    })),
            )
            .separator()
            .items(["  ", "    ", "        "].map(|indent| {
                let mut item = menu_item(indent.len().to_string())
                    .selected(indent == self.nav.indent())
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.nav.set_indent(indent);
                        cx.notify();
                    }));
                if indent.len() == 2 {
                    item = item.section(tt("files.settings.tabSize"));
                }
                item
            }));
        let header = pane::workspace_header(Some(tt("pane.files.title")))
            .when(!ordered.is_empty(), |header| {
                header.strip(
                    row()
                        .id("file-tabs")
                        .flex_1()
                        .min_w_0()
                        .h_full()
                        .overflow_x_scroll()
                        .track_scroll(&scroll)
                        .children(tabs),
                )
            })
            .child(
                row()
                    .flex_none()
                    .gap(px(2.))
                    .child(
                        icon_button("refresh", "refresh", tt("common.action.refresh"))
                            .hit_size(30.)
                            .disabled(self.roots.loading() || self.local().is_none())
                            .on_click(cx.listener(|this, _, _, cx| this.refresh(cx))),
                    )
                    .child(
                        icon_button("tree", "list", tt("files.tree.toggle"))
                            .hit_size(30.)
                            .selected(self.show_tree)
                            .on_click(cx.listener(|this, _, _, cx| this.toggle_tree(cx))),
                    )
                    .child(settings),
            );
        self.ctx.workspace_header(Pane::Files, header, cx)
    }

    fn toggle_tree(&mut self, cx: &mut Context<Self>) {
        self.show_tree = !self.show_tree;
        cx.notify();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preview_replacement_and_closing_selected_tabs_keep_the_neighbor() {
        let mut tabs = Tabs::default();
        let [a, b, c, d] = ["a", "b", "c", "d"].map(String::from);
        tabs.open(&a);
        tabs.open(&b);
        tabs.pin(b.clone(), true);
        tabs.open(&c);
        tabs.pin(c.clone(), true);
        tabs.open(&d);
        assert_eq!(tabs.paths, [b.clone(), c.clone(), d.clone()]);
        assert_eq!(tabs.close(&[c], Some(&b)), Some(b.clone()));
        assert_eq!(
            tabs.close(std::slice::from_ref(&d), Some(&d)),
            Some(b.clone())
        );
        assert_eq!(tabs.close(std::slice::from_ref(&b), Some(&b)), None);
    }
}
