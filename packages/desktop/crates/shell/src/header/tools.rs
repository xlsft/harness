//! Header shortcuts and the full tools menu share the pane registry's command handling.

use gpui::{ClipboardItem, Context, IntoElement};
use harness_locales::tt;
use harness_ui::{Menu, MenuItem, menu, menu_item, primary_shortcut};
use harness_wire::harness::agent::v1::{SessionInfo, SetKeepAwakeRequest};
use std::sync::Arc;

use super::{Pane, Shell};

const TOOLS: &[Pane] = &[
    Pane::Terminal,
    Pane::Browser,
    Pane::Files,
    Pane::Changes,
    Pane::SideChats,
    Pane::Tasks,
    Pane::Agents,
    Pane::Simulator,
];

pub(super) fn buttons(compact: bool) -> impl Iterator<Item = Pane> {
    [
        Pane::Tasks,
        Pane::Terminal,
        Pane::Browser,
        Pane::Files,
        Pane::Changes,
    ]
    .into_iter()
    .filter(move |pane| !compact || matches!(pane, Pane::Tasks | Pane::Terminal))
}

impl Shell {
    pub(super) fn tools_menu(&self, trigger: impl IntoElement, cx: &Context<Self>) -> Menu {
        let entries = TOOLS
            .iter()
            .copied()
            .filter(|pane| {
                !matches!(
                    pane,
                    Pane::Agents | Pane::Tasks | Pane::SideChats | Pane::Simulator
                ) || self.pane_available(*pane)
            })
            .map(|pane| {
                let item = self.pane_item(pane, cx);
                match pane {
                    Pane::Terminal => item.icon("term").trailing(primary_shortcut("J")),
                    Pane::Browser => item.icon("globe-stand").trailing(primary_shortcut("⇧B")),
                    Pane::Files => item.trailing(primary_shortcut("⇧E")),
                    Pane::SideChats => item.trailing(primary_shortcut(";")),
                    Pane::Tasks => menu_item(tt("session.header.backgroundTasks"))
                        .icon("diamond")
                        .selected(self.panes.is_open(pane))
                        .on_click(cx.listener(move |this, _, window, cx| {
                            this.toggle_pane(pane, window, cx)
                        })),
                    Pane::Changes => item.debug_id("session-tools-changes"),
                    Pane::Agents => item.icon("ai"),
                    _ => item,
                }
            });
        let extra = Pane::ALL
            .iter()
            .copied()
            .filter(|pane| pane.session() && !TOOLS.contains(pane))
            .map(|pane| self.pane_item(pane, cx));
        let tools = menu("session-tools", trigger)
            .items(entries)
            .separator()
            .items(extra);
        if let Some(awake) = self.awake_action(cx) {
            tools
                .separator()
                .item(awake.description(tt("session.header.awakeHint")))
        } else {
            tools
        }
    }

    pub(crate) fn title_actions(
        &self,
        actions: Menu,
        info: &SessionInfo,
        cx: &Context<Self>,
    ) -> Menu {
        let id = info.id.clone();
        let mut actions = actions;
        if let Some(awake) = self.awake_action(cx) {
            let modes = self.header_modes(info, cx);
            let mut modes = modes.into_iter();
            if let Some(first) = modes.next() {
                actions = actions
                    .separator()
                    .item(first.section(tt("composer.mode.permission")))
                    .items(modes);
            }
            actions = actions.separator().item(awake);
        }
        actions.item(
            menu_item(tt("session.header.copyId"))
                .icon("copy")
                .on_click(move |_, _, cx| {
                    cx.write_to_clipboard(ClipboardItem::new_string(id.clone()));
                }),
        )
    }

    fn awake_action(&self, cx: &Context<Self>) -> Option<MenuItem> {
        let active = self.active.as_ref()?;
        let session = active.read().ok()?;
        let info = session.info()?;
        if !session.writable() || self.selected.as_ref() != Some(&info.id) {
            return None;
        }
        let id = info.id.clone();
        let enabled = info.keep_awake;
        Some(
            menu_item(tt("settings.power.preventSleep"))
                .icon("sun")
                .selected(enabled)
                .on_click(cx.listener(move |this, _, _, cx| this.set_awake(&id, !enabled, cx))),
        )
    }

    fn set_awake(&mut self, id: &str, enabled: bool, cx: &mut Context<Self>) {
        let Some(active) = self.active.clone() else {
            return;
        };
        if self.selected.as_deref() != Some(id)
            || !active.read().is_ok_and(|session| {
                session.writable()
                    && session.id() == id
                    && session
                        .info()
                        .is_some_and(|info| info.keep_awake != enabled)
            })
        {
            return;
        }
        let service = self.service();
        let request = SetKeepAwakeRequest {
            session_id: id.into(),
            enabled,
        };
        // The session stream owns the check mark. A completed write must not affect a replacement session.
        cx.spawn(async move |owner, cx| {
            if let Err(message) = service.set_keep_awake(request).await {
                let _ = owner.update(cx, |this, cx| {
                    if this
                        .active
                        .as_ref()
                        .is_some_and(|current| Arc::ptr_eq(current, &active))
                    {
                        this.error = Some(message);
                        cx.notify();
                    }
                });
            }
        })
        .detach();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compact_header_keeps_task_and_terminal_shortcuts_and_the_menu_covers_all_buttons() {
        assert!(buttons(true).eq([Pane::Tasks, Pane::Terminal]));
        assert!(buttons(false).all(|pane| TOOLS.contains(&pane)));
        for (index, pane) in TOOLS.iter().enumerate() {
            assert!(!TOOLS[..index].contains(pane));
        }
    }
}
