use gpui::{Context, Div, Entity, Subscription, Window, div, prelude::*, px};
use harness_input::{Changed, Placeholder, TextInput};
use harness_locales::{format_tt, tt};
use harness_ui::{
    MenuAnchor, MenuItem, Theme, icon, icon_button, menu, menu_item, pane, row, tooltip,
};
use harness_wire::harness::agent::v1::{DiffBase, DiffBaseKind};

use super::Changes;

pub(super) struct Filter {
    input: Entity<TextInput>,
    _changed: Subscription,
}

impl Filter {
    pub(super) fn new(window: &mut Window, cx: &mut Context<Changes>) -> Self {
        let input = cx.new(|cx| {
            TextInput::single_line(
                Placeholder::Localized(|| tt("session.changes.branches.filter")),
                window,
                cx,
            )
            .menu_search()
        });
        let changed = cx.subscribe(&input, |_, _, _: &Changed, cx| cx.notify());
        Self {
            input,
            _changed: changed,
        }
    }
}

pub(super) fn branch(name: &str) -> DiffBase {
    DiffBase {
        kind: DiffBaseKind::Ref.into(),
        r#ref: name.to_owned(),
        ..Default::default()
    }
}

pub(super) fn commit(sha: &str) -> DiffBase {
    DiffBase {
        kind: DiffBaseKind::Commit.into(),
        sha: sha.to_owned(),
        ..Default::default()
    }
}

impl Changes {
    fn comparison(&self) -> String {
        if let Some(data) = self.diff.data().filter(|data| !data.base_label.is_empty()) {
            let head = if data.head_label.is_empty() {
                tt("session.changes.comparison.workingTree")
            } else {
                &data.head_label
            };
            return format!("{} → {head}", data.base_label);
        }
        match self.base.kind() {
            DiffBaseKind::Ref => self.base.r#ref.clone(),
            DiffBaseKind::Commit => self.base.sha.chars().take(7).collect(),
            DiffBaseKind::Uncommitted => tt("session.changes.comparison.uncommitted").into(),
            _ => tt("session.changes.comparison.all").into(),
        }
    }

    fn option(&self, item: MenuItem, base: DiffBase, cx: &Context<Self>) -> MenuItem {
        item.selected(base == self.base)
            .on_click(cx.listener(move |this, _, _, cx| this.select(base.clone(), cx)))
    }

    pub(super) fn toolbar(&self, theme: Theme, cx: &Context<Self>) -> Div {
        let owner = cx.weak_entity();
        let modes = div()
            .id("changes-mode")
            .child(self.mode.tabs(theme, move |mode, _, cx| {
                let _ = owner.update(cx, |this, cx| {
                    this.mode = mode;
                    this.list
                        .splice(0..this.list.item_count(), this.list.item_count());
                    cx.notify();
                });
            }));
        if !self.local() {
            return pane::toolbar(theme).justify_end().child(modes);
        }
        let bases = self.bases.data();
        let trigger = row()
            .debug_selector(|| "changes-compare".into())
            .gap(px(6.))
            .min_w_0()
            .child(
                div()
                    .truncate()
                    .text_color(theme.strong)
                    .child(self.comparison()),
            )
            .child(icon("down", 12., theme.muted));
        let mut all = menu_item(tt("session.changes.comparison.all"));
        if let Some(data) = bases.filter(|data| !data.default_base_label.is_empty()) {
            all = all.description(data.default_base_label.clone());
        }
        let mut compare = menu("comparison", trigger, theme)
            .anchor(MenuAnchor::BottomLeft)
            .width(320.)
            .on_open(cx.listener(|this, _, window, cx| {
                this.filter
                    .input
                    .update(cx, |input, cx| input.set_value("", window, cx));
                this.load_bases(cx);
            }))
            .item(self.option(
                all,
                DiffBase {
                    kind: DiffBaseKind::All.into(),
                    ..Default::default()
                },
                cx,
            ));
        if let Some(data) = bases.filter(|data| data.in_git) {
            let query = self.filter.input.read(cx).value().trim().to_lowercase();
            compare = compare
                .search(self.filter.input.clone())
                .item(self.option(
                    menu_item(tt("session.changes.comparison.uncommitted")),
                    DiffBase {
                        kind: DiffBaseKind::Uncommitted.into(),
                        ..Default::default()
                    },
                    cx,
                ))
                .separator()
                .item(menu_item(tt("session.changes.comparison.base")));
            let mut branches = data
                .branches
                .iter()
                .filter(|item| query.is_empty() || item.name.to_lowercase().contains(&query))
                .peekable();
            if branches.peek().is_none() {
                compare = compare.item(menu_item(tt("session.changes.branches.noMatches")));
            }
            compare = compare.items(branches.map(|item| {
                self.option(
                    menu_item(item.name.clone()).icon("branch"),
                    branch(&item.name),
                    cx,
                )
            }));
            if data.branches_truncated {
                compare = compare.item(menu_item(format_tt(
                    "session.changes.branches.limit",
                    &[&data.branches.len()],
                )));
            }
            if query.is_empty() && !data.commits.is_empty() {
                compare = compare
                    .separator()
                    .item(menu_item(tt("session.changes.commits.title")))
                    .items(data.commits.iter().map(|item| {
                        self.option(
                            menu_item(item.subject.clone())
                                .description(item.sha.chars().take(7).collect::<String>()),
                            commit(&item.sha),
                            cx,
                        )
                    }));
                if data.commits_truncated {
                    compare = compare.item(menu_item(format_tt(
                        "session.changes.commits.limit",
                        &[&data.commits.len()],
                    )));
                }
            }
        }
        let busy = self.diff.loading() || self.status.loading() || self.bases.loading();
        pane::toolbar(theme)
            .child(
                div()
                    .id("compare-hint")
                    .min_w_0()
                    .flex_1()
                    .tooltip(tooltip(tt("session.changes.comparison.select")))
                    .child(compare),
            )
            .child(modes)
            .child(
                icon_button(
                    "refresh-changes",
                    if busy { "loading" } else { "refresh" },
                    tt("common.action.refresh"),
                    theme,
                )
                .disabled(busy)
                .on_click(cx.listener(|this, _, _, cx| this.refresh(cx))),
            )
    }
}
