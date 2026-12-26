//! Settings overlay the current destination without modifying its tab or navigation history.
use super::{PaneContext, Shell, settings};
use crate::Screen;
use gpui::{App, Context, Window, prelude::*};
use harness_locales::tt;
use harness_ui::{Modal, modal};

impl Shell {
    pub(crate) fn open_settings(
        &mut self,
        section: Option<String>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if !matches!(self.screen, Screen::Sessions) || self.navigating {
            return;
        }
        self.sidebar.close_overlays();
        let context = self.pane_context(true, section, cx);
        self.settings = Some(settings::open(context, window, cx));
        cx.notify();
    }

    pub(crate) fn settings_dialog(&self, cx: &Context<Self>) -> Option<Modal> {
        let view = self.settings.clone()?;
        Some(
            modal("settings-dialog", tt("pane.settings.title"))
                .window(920., 680.)
                .child(view)
                .on_dismiss(cx.listener(|shell, _, _, cx| {
                    shell.settings = None;
                    cx.notify();
                })),
        )
    }
}

impl PaneContext {
    pub(super) fn open_settings(&self, section: &str, window: &mut Window, cx: &mut App) {
        let _ = self.shell.update(cx, |shell, cx| {
            shell.open_settings(Some(section.to_owned()), window, cx);
        });
    }
}
