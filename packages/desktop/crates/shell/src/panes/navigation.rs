//! Route workspace commands through the owning window.
use super::{Pane, PaneContext};
use gpui::{App, Window};
use harness_actions::Command;

impl PaneContext {
    pub(super) fn open_session(&self, id: &str, cx: &mut App) {
        let _ = self.shell.update(cx, |shell, cx| {
            if !id.is_empty() && shell.can_navigate() {
                shell.navigate(Command::Open(id.to_owned()), cx);
            }
        });
    }

    pub(super) fn can_open(&self, pane: Pane, cx: &App) -> bool {
        self.shell
            .upgrade()
            .is_some_and(|shell| shell.read(cx).pane_available(pane))
    }

    pub(super) fn open_pane(&self, pane: Pane, window: &mut Window, cx: &mut App) {
        let _ = self
            .shell
            .update(cx, |shell, cx| shell.open_pane(pane, window, cx));
    }

    pub(super) fn open_target(&self, pane: Pane, target: &str, window: &mut Window, cx: &mut App) {
        let _ = self.shell.update(cx, |shell, cx| {
            if shell.selected.as_deref().unwrap_or_default() == self.session_id {
                shell.open_target(pane, target, window, cx);
            }
        });
    }

    pub(super) fn close_pane(&self, pane: Pane, source: gpui::EntityId, cx: &mut App) {
        let _ = self
            .shell
            .update(cx, |shell, cx| shell.close_pane_source(pane, source, cx));
    }
}
