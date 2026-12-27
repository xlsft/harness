use std::{collections::HashSet, path::Path};

use gpui::{AnyElement, Context, SharedString, Window, div, prelude::*};
use harness_locales::{format_tt, tt};
use harness_ui::{MenuAnchor, Theme, icon_button, menu, menu_item};
use harness_wire::harness::agent::v1::SessionInfo;

use super::{
    actions::{folder_actions, pin_action},
    groups::{Grouping, Section, checkout},
};
use crate::{Shell, panes::Pane};

pub(super) fn folder<'a>(
    section: Section<'a>,
    items: &[&'a SessionInfo],
    grouping: Grouping,
) -> &'a str {
    if let Section::Project(entry) = section {
        return entry.primary();
    }
    if !matches!(section, Section::Folder(_)) {
        return "";
    }
    let local = items
        .iter()
        .find(|info| !info.remote && !info.cwd.is_empty())
        .or_else(|| {
            items
                .iter()
                .find(|info| info.device_name == "this computer" && !info.cwd.is_empty())
        });
    let Some(info) = local else { return "" };
    let path = if grouping == Grouping::Project {
        checkout(info)
    } else {
        &info.cwd
    };
    if Path::new(path).is_absolute() {
        path
    } else {
        ""
    }
}

impl Shell {
    /// Stable group keys persisted separately from individual session pins.
    pub fn pinned_groups(&self) -> &HashSet<String> {
        &self.sidebar.pins
    }

    /// Restore the user's group order before showing the sidebar.
    pub fn set_pinned_groups(&mut self, pins: HashSet<String>) {
        self.sidebar.pins = pins;
        self.sidebar.history.invalidate();
    }

    fn start_in(&mut self, path: &str, window: &mut Window, cx: &mut Context<Self>) {
        if self.new_session(window, cx) {
            self.choose_folder(path.to_owned(), cx);
        }
    }

    pub(super) fn group_actions(
        &self,
        section: Section<'_>,
        path: &str,
        cx: &mut Context<Self>,
    ) -> impl Iterator<Item = AnyElement> + use<> {
        let theme = Theme::current();

        let key = section.key().to_owned();
        let create = SharedString::from(path.to_owned());
        let plus = create.clone();
        let trigger = icon_button(
            "trigger",
            "more",
            format_tt("session.group.actions", &[&section.label()]),
        )
        .hit_size(20.)
        .size(13.)
        .color(theme.muted);
        let mut actions = menu(
            SharedString::from(format!("group-actions-{key}")),
            div()
                .debug_selector(|| format!("group-actions-{key}"))
                .child(trigger),
        )
        .anchor(MenuAnchor::BottomLeft)
        .request_open(matches!(&self.sidebar.context_menu, Some(super::ContextMenu::Group(target)) if target == &key))
        .disabled(self.busy())
        .item(
            menu_item(tt("session.action.create"))
                .icon("plus")
                .debug_id("group-create")
                .on_click(
                    cx.listener(move |this, _, window, cx| this.start_in(&create, window, cx)),
                ),
        );
        if !path.is_empty() && self.pane_available(Pane::Terminal) {
            let cwd = path.to_owned();
            actions = actions.item(
                menu_item(tt("session.tasks.openTerminal"))
                    .icon("term")
                    .on_click(cx.listener(move |this, _, window, cx| {
                        this.show_pane(Pane::Terminal, Some(cwd.clone()), window, cx)
                    })),
            );
        }
        let button = icon_button(
            SharedString::from(format!("group-create-{key}")),
            "plus",
            tt("session.action.create"),
        )
        .hit_size(20.)
        .size(13.)
        .disabled(self.busy());
        let button = match section {
            Section::Project(entry) if entry.folders.len() > 1 => Some(
                menu(
                    SharedString::from(format!("group-folders-{key}")),
                    button.color(theme.muted),
                )
                .anchor(MenuAnchor::BottomLeft)
                .disabled(self.busy())
                .items(entry.folders.iter().map(|link| {
                    let folder = link.folder.clone();
                    menu_item(folder.clone()).icon("folder").on_click(
                        cx.listener(move |this, _, window, cx| this.start_in(&folder, window, cx)),
                    )
                }))
                .into_any_element(),
            ),
            _ if path.is_empty() && section != Section::Chats => None,
            _ => Some(
                button
                    .on_click(
                        cx.listener(move |this, _, window, cx| this.start_in(&plus, window, cx)),
                    )
                    .into_any_element(),
            ),
        };
        let pin = pin_action(self.sidebar.pins.contains(&key))
            .debug_id("group-pin")
            .on_click(cx.listener(move |this, _, _, cx| {
                if !this.sidebar.pins.remove(&key) {
                    this.sidebar.pins.insert(key.clone());
                }
                this.sidebar.history.invalidate();
                cx.notify();
            }));
        let mut actions = actions.item(pin);
        if self.can_edit_projects() && !path.is_empty() {
            let id = match section {
                Section::Project(entry) => Some(entry.project.id.clone()),
                _ => None,
            };
            let label = super::projects::editor_title(id.is_some());
            let seed = path.to_owned();
            actions = actions.item(
                menu_item(label)
                    .debug_id("group-project")
                    .icon("folder")
                    .on_click(cx.listener(move |this, _, window, cx| {
                        this.edit_project(id.as_deref(), &seed, window, cx);
                    })),
            );
        }
        let actions = folder_actions(actions, path, self.active_host.is_none());
        let unregistered = !matches!(section, Section::Project(_)) && !path.is_empty();
        let actions = self.group_project_actions(actions, unregistered.then_some(path), cx);
        std::iter::once(actions.into_any_element()).chain(button)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_wire::harness::agent::v1::Worktree;

    #[test]
    fn groups_only_offer_local_folders_and_use_the_project_checkout() {
        let mut session = SessionInfo {
            cwd: "/tmp/worktree".into(),
            worktree: Some(Worktree {
                repository_path: "/repo".into(),
                ..Default::default()
            }),
            ..Default::default()
        };
        let group = Section::Folder("repo");
        assert_eq!(
            folder(group, &[&session], Grouping::Directory),
            "/tmp/worktree"
        );
        assert_eq!(folder(group, &[&session], Grouping::Project), "/repo");
        assert_eq!(folder(Section::Chats, &[&session], Grouping::Project), "");
        session.remote = true;
        assert_eq!(folder(group, &[&session], Grouping::Project), "");
        session.device_name = "this computer".into();
        assert_eq!(folder(group, &[&session], Grouping::Project), "/repo");
        let local = SessionInfo {
            cwd: "/another/repo".into(),
            ..Default::default()
        };
        assert_eq!(
            folder(group, &[&session, &local], Grouping::Project),
            "/another/repo"
        );
        session.cwd = "relative".into();
        assert_eq!(folder(group, &[&session], Grouping::Directory), "");
    }
}
