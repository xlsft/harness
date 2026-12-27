use super::{Pane, Shell};
use crate::Command;
use gpui::{Context, KeyDownEvent, Window};

impl Shell {
    pub(crate) fn pane_key(
        &mut self,
        event: &KeyDownEvent,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> bool {
        let key = &event.keystroke;
        if self.page.is_some() && key.key != "," {
            return false;
        }
        if key.key == "escape" && key.modifiers.number_of_modifiers() == 0 && !event.is_held {
            if let Some(active) = self.panes.active()
                && self.panes.layout.expanded.remove(&active)
            {
                cx.notify();
                return true;
            }
            if self.editor.read(cx).composing()
                || self.busy()
                || self.show_sidebar
                || self.decision.is_some()
                || self.dictation.active()
                || self.panes.focus.contains_focused(window, cx)
            {
                return false;
            }
            let running = self.active.as_ref().and_then(|session| {
                let session = session.read().ok()?;
                (session.writable() && session.turn_running()).then(|| session.id().to_owned())
            });
            if let Some(id) = running {
                self.resolve(Command::Interrupt(id), cx);
                return true;
            }
            return false;
        }
        if key.key == "o"
            && key.modifiers.control
            && key.modifiers.number_of_modifiers() == 1
            && self.active.is_some()
        {
            if !event.is_held {
                self.transcript
                    .update(cx, |view, cx| view.toggle_verbose(cx));
            }
            return true;
        }
        if !key.modifiers.secondary()
            || key.modifiers.number_of_modifiers() != 1 + u8::from(key.modifiers.shift)
        {
            return false;
        }
        let pane = match (key.key.as_str(), key.modifiers.shift) {
            (",", false) => {
                if !event.is_held {
                    self.open_settings(None, window, cx);
                }
                return true;
            }
            ("j", false) => Pane::Terminal,
            (";", false) => Pane::SideChats,
            ("b", true) => Pane::Browser,
            ("e", true) => Pane::Files,
            _ => return false,
        };
        if !self.pane_available(pane) {
            return false;
        }
        self.toggle_pane(pane, window, cx);
        true
    }
}
