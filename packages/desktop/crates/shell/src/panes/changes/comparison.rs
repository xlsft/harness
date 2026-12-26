use gpui::{
    Context, Div, Entity, Focusable, KeyDownEvent, Subscription, Window, div, prelude::*, px,
};
use harness_input::{Changed, TextInput};
use harness_locales::{format_tt, tt};
use harness_ui::{
    MenuAnchor, MenuItem, Theme, column, icon, icon_button, list_action, menu, menu_item, pane,
    row, tooltip,
};
use harness_wire::harness::agent::v1::{DiffBase, DiffBaseKind};

use super::Changes;

pub(super) struct Filter {
    input: Entity<TextInput>,
    _changed: Subscription,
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
                tt("working tree")
            } else {
                &data.head_label
            };
            return format!("{} → {head}", data.base_label);
        }
        match self.base.kind() {
            DiffBaseKind::Ref => self.base.r#ref.clone(),
            DiffBaseKind::Commit => self.base.sha.chars().take(7).collect(),
            DiffBaseKind::Uncommitted => tt("Uncommitted changes").into(),
            _ => tt("All changes").into(),
        }
    }

    fn option(&self, item: MenuItem, base: DiffBase, cx: &Context<Self>) -> MenuItem {
        item.selected(base == self.base)
            .on_click(cx.listener(move |this, _, _, cx| this.select(base.clone(), cx)))
    }

    fn filter(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let input = cx.new(|cx| TextInput::single_line(tt("Filter branches"), window, cx));
        let changed = cx.subscribe(&input, |_, _, _: &Changed, cx| cx.notify());
        input.read(cx).focus_handle(cx).focus(window);
        self.filter = Some(Filter {
            input,
            _changed: changed,
        });
        cx.notify();
    }

    pub(super) fn branches(&self, filter: &Filter, theme: Theme, cx: &mut Context<Self>) -> Div {
        let query = filter.input.read(cx).value().trim().to_lowercase();
        let mut rows = pane::body("branches", theme);
        let mut matches = 0;
        if let Some(bases) = self.bases.data() {
            for (index, item) in bases.branches.iter().enumerate() {
                if !item.name.to_lowercase().contains(&query) {
                    continue;
                }
                matches += 1;
                let base = branch(&item.name);
                rows = rows.child(
                    list_action(pane::item(("branch", index), theme), theme)
                        .tooltip(tooltip(item.name.clone()))
                        .child(icon("branch", 14., theme.muted))
                        .child(div().flex_1().truncate().child(item.name.clone()))
                        .when(self.base == base, |row| {
                            row.child(icon("check", 13., theme.accent))
                        })
                        .on_click(cx.listener(move |this, _, _, cx| this.select(base.clone(), cx))),
                );
            }
            if bases.branches_truncated {
                rows = rows.child(pane::section(
                    format_tt("Showing the first {0} branches", &[&bases.branches.len()]),
                    theme,
                ));
            }
        }
        column()
            .min_h_0()
            .flex_1()
            .on_key_down(cx.listener(|this, event: &KeyDownEvent, _, cx| {
                if event.keystroke.key == "escape" {
                    this.filter = None;
                    cx.stop_propagation();
                    cx.notify();
                }
            }))
            .child(
                pane::toolbar(theme)
                    .child(div().flex_1().min_w_0().child(filter.input.clone()))
                    .child(
                        icon_button("close-filter", "close", tt("Close"), theme).on_click(
                            cx.listener(|this, _, _, cx| {
                                this.filter = None;
                                cx.notify();
                            }),
                        ),
                    ),
            )
            .child(rows.when(matches == 0, |rows| {
                rows.child(pane::empty("branch", tt("No matching branches"), "", theme))
            }))
    }

    pub(super) fn toolbar(&self, theme: Theme, cx: &Context<Self>) -> Div {
        let bases = self.bases.data();
        let trigger = row()
            .gap(px(6.))
            .min_w_0()
            .child(
                div()
                    .truncate()
                    .text_color(theme.strong)
                    .child(self.comparison()),
            )
            .child(icon("down", 12., theme.muted));
        let mut all = menu_item(tt("All changes"));
        if let Some(data) = bases.filter(|data| !data.default_base_label.is_empty()) {
            all = all.description(data.default_base_label.clone());
        }
        let mut compare = menu("comparison", trigger, theme)
            .anchor(MenuAnchor::BottomLeft)
            .width(320.)
            .item(self.option(
                all,
                DiffBase {
                    kind: DiffBaseKind::All.into(),
                    ..Default::default()
                },
                cx,
            ));
        if let Some(data) = bases.filter(|data| data.in_git) {
            compare = compare
                .item(self.option(
                    menu_item(tt("Uncommitted changes")),
                    DiffBase {
                        kind: DiffBaseKind::Uncommitted.into(),
                        ..Default::default()
                    },
                    cx,
                ))
                .separator()
                .item(
                    menu_item(tt("Compare against"))
                        .icon("branch")
                        .disabled(data.branches.is_empty())
                        .on_click(cx.listener(|this, _, window, cx| this.filter(window, cx))),
                )
                .item(menu_item(tt("Commits")))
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
                    "Showing the first {0} commits",
                    &[&data.commits.len()],
                )));
            }
        }
        let owner = cx.weak_entity();
        let busy = self.diff.loading() || self.status.loading() || self.bases.loading();
        pane::toolbar(theme)
            .child(
                div()
                    .id("compare-hint")
                    .min_w_0()
                    .flex_1()
                    .tooltip(tooltip(tt("Compare with")))
                    .child(compare),
            )
            .child(
                div()
                    .id("changes-mode")
                    .child(self.mode.tabs(theme, move |mode, _, cx| {
                        let _ = owner.update(cx, |this, cx| {
                            this.mode = mode;
                            this.list
                                .splice(0..this.list.item_count(), this.list.item_count());
                            cx.notify();
                        });
                    })),
            )
            .child(
                icon_button(
                    "refresh-changes",
                    if busy { "loading" } else { "refresh" },
                    tt("Refresh"),
                    theme,
                )
                .disabled(busy)
                .on_click(cx.listener(|this, _, _, cx| this.refresh(cx))),
            )
    }
}
