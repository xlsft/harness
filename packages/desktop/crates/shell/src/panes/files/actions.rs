use std::path::Path;

use gpui::{Context, SharedString, prelude::*, px};
use harness_locales::tt;
use harness_ui::{Menu, Theme, icon, menu, menu_item, row, tooltip};

use super::{
    Files,
    navigation::{relative, resolve},
};
use crate::panes::{Pane, file_actions};

impl Files {
    pub(super) fn actions(
        &self,
        path: &str,
        directory: bool,
        deleted: bool,
        theme: Theme,
        cx: &Context<Self>,
    ) -> Menu {
        let trigger = row()
            .id("file-options")
            .size(px(20.))
            .justify_center()
            .rounded(px(4.))
            .tooltip(tooltip(tt("session.changes.file.actions")))
            .hover(|row| row.bg(theme.raised))
            .child(icon("more", 13., theme.muted));
        let mut actions = menu(
            SharedString::from(format!("options-{path}")),
            trigger,
            theme,
        );
        let Some(roots) = self.roots.data() else {
            return actions.disabled(true);
        };
        let Some((absolute, root)) = resolve(path, &roots.roots) else {
            return actions.disabled(true);
        };
        let relative = relative(&absolute, root);
        if !directory && self.ctx.can_open(Pane::Changes, cx) {
            let target = absolute.clone();
            actions = actions.item(menu_item(tt("files.action.diff")).icon("diff").on_click(
                cx.listener(move |this, _, window, cx| {
                    this.ctx.open_target(Pane::Changes, &target, window, cx)
                }),
            ));
        }
        if deleted {
            return actions;
        }
        let items = if directory {
            file_actions::folder_items(&self.ctx, &absolute, relative)
        } else {
            file_actions::items(&self.ctx, &absolute, relative)
        };
        actions = actions.items(items);
        let folder = if directory {
            Some(Path::new(path))
        } else {
            Path::new(path).parent()
        };
        if let Some(folder) = folder.and_then(Path::to_str)
            && self.ctx.can_open(Pane::Terminal, cx)
        {
            let target = folder.to_owned();
            actions = actions.item(
                menu_item(tt("session.tasks.openTerminal"))
                    .icon("terminal")
                    .on_click(cx.listener(move |this, _, window, cx| {
                        this.ctx.open_target(Pane::Terminal, &target, window, cx)
                    })),
            );
        }
        actions
    }
}
