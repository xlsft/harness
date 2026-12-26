use gpui::{Context, Div, Rgba, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{Theme, column, icon, icon_button, mono, panel, row};
use harness_wire::harness::agent::v1::SubagentState;
use harness_workspace::{Command, ToolCall};

use crate::{Invoke, Transcript, content::warning, timeline::Row};
use harness_session::Session;
use std::sync::{Arc, RwLock, Weak};

#[derive(Clone)]
struct Target {
    session: Weak<RwLock<Session>>,
    log_id: String,
    index: usize,
    id: String,
}

impl Target {
    fn active(&self, view: &Transcript) -> bool {
        self.log_id == view.log_id
            && view
                .session
                .as_ref()
                .is_some_and(|session| self.session.ptr_eq(&Arc::downgrade(session)))
            && matches!(view.timeline.rows.get(self.index), Some(Row::Tool(key)) if key == &self.id)
    }
}

fn status(call: ToolCall<'_>, theme: Theme) -> (&'static str, Rgba) {
    if let Some(agent) = call.subagent {
        return match agent.state() {
            SubagentState::Queued | SubagentState::Unspecified => (tt("Queued"), theme.muted),
            SubagentState::Running => (tt("Running"), theme.accent),
            SubagentState::Finished => (tt("Completed"), theme.muted),
            SubagentState::Failed => (tt("Failed"), theme.bad),
            SubagentState::Stopped | SubagentState::Interrupted => (tt("Interrupted"), theme.warn),
        };
    }
    match call.finished {
        Some(result) if result.interrupted => (tt("Interrupted"), theme.warn),
        Some(result) if result.is_error => (tt("Failed"), theme.bad),
        Some(result) if result.background.is_some() => (tt("In background"), theme.cyan),
        Some(_) => (tt("Completed"), theme.muted),
        None if call.started.is_some() => (tt("Running"), theme.accent),
        None => (tt("Pending"), theme.muted),
    }
}

impl Transcript {
    pub(super) fn card(
        &self,
        index: usize,
        id: &str,
        call: ToolCall<'_>,
        theme: Theme,
        window: &mut gpui::Window,
        cx: &mut Context<Self>,
    ) -> Div {
        let card = self.registry.present(call, self.capabilities);
        let (label, color) = status(call, theme);
        let glyph = card.icon.name();
        let mut header = row()
            .min_w_0()
            .gap(px(9.))
            .px(px(12.))
            .py(px(6.))
            .text_size(px(12.5))
            .line_height(px(18.))
            .text_color(theme.muted)
            .child(icon(glyph, 14., theme.muted))
            .child(
                column()
                    .flex_1()
                    .min_w_0()
                    .gap(px(2.))
                    .child(card.title)
                    .when_some(card.warning, |title, text| {
                        title.child(warning(text, theme))
                    }),
            )
            .child(div().text_size(px(11.)).text_color(color).child(label));
        let Some(session) = self.session.as_ref() else {
            return panel(theme).child(header);
        };
        let target = Target {
            session: Arc::downgrade(session),
            log_id: self.log_id.clone(),
            index,
            id: id.to_owned(),
        };
        let open = self.expanded.contains(id);
        let mut images = crate::preview::images(call).peekable();
        let has_images = images.peek().is_some();
        if card.body.is_some() || has_images {
            let target = target.clone();
            let label = if open {
                tt("Hide output")
            } else {
                tt("Show output")
            };
            header = header.child(
                icon_button(
                    ("disclosure", index),
                    if open { "down" } else { "right" },
                    label,
                    theme,
                )
                .size(13.)
                .hit_size(24.)
                .on_click(cx.listener(move |this, _, _, cx| {
                    if !target.active(this) {
                        return;
                    }
                    if !this.expanded.remove(&target.id) {
                        this.expanded.insert(target.id.clone());
                    }
                    this.list.splice(index..index + 1, 1);
                    cx.notify();
                })),
            );
        }
        for command in card.actions {
            let (glyph, label) = match command {
                Command::BackgroundToolCall => ("background", tt("Run in background")),
                Command::InterruptTurn => ("stop", tt("Stop turn")),
                #[cfg(target_os = "macos")]
                Command::OpenFile => ("folder", tt("Show in Finder")),
                #[cfg(not(target_os = "macos"))]
                Command::OpenFile => ("folder", tt("Show in folder")),
            };
            let target = target.clone();
            header = header.child(
                icon_button((glyph, index), glyph, label, theme)
                    .size(14.)
                    .hit_size(24.)
                    .disabled(self.busy)
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.invoke(&target, command, cx);
                    })),
            );
        }
        let mut view = panel(theme).child(header);
        if open && let Some(body) = card.body {
            view = view.child(
                div()
                    .bg(theme.ground)
                    .font_family(mono(cx))
                    .text_size(px(12.))
                    .line_height(px(18.))
                    .px(px(12.))
                    .py(px(8.))
                    .child(body),
            );
        }
        if open && has_images {
            let mut previews = harness_ui::Previews::default();
            view = view.child(
                column()
                    .gap(px(6.))
                    .p(px(8.))
                    .border_t_1()
                    .border_color(theme.line)
                    .children(images.map(|image| {
                        previews.render(index, &image.media_type, &image.data, theme, window, cx)
                    })),
            );
        }
        view
    }

    fn invoke(&self, target: &Target, command: Command, cx: &mut Context<Self>) {
        if self.busy || !target.active(self) {
            return;
        }
        let Some(session) = target.session.upgrade() else {
            return;
        };
        let Ok(current) = session.read() else { return };
        if current.log_id() != target.log_id {
            return;
        }
        let Some(call) = current.tool(&target.id) else {
            return;
        };
        if self.registry.allows(call, self.capabilities, command) {
            cx.emit(Invoke {
                command,
                tool_use_id: target.id.clone(),
            });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_workspace::Registry;

    #[test]
    fn a_finished_invocation_can_still_have_a_running_agent() {
        let agent = harness_wire::harness::agent::v1::SubagentInfo {
            state: SubagentState::Running.into(),
            ..Default::default()
        };
        let call = ToolCall {
            subagent: Some(&agent),
            finished: Some(&Default::default()),
            ..Default::default()
        };
        assert_eq!(status(call, Theme::dark()).0, tt("Running"));
    }

    #[test]
    fn a_stale_control_cannot_target_a_reused_tool_id() {
        let first = Arc::new(RwLock::new(Session::new("session")));
        let mut view = Transcript::new(Arc::new(Registry::default()));
        view.session = Some(first.clone());
        view.timeline.rows.push(Row::Tool("call".to_owned()));
        let target = Target {
            session: Arc::downgrade(&first),
            log_id: String::new(),
            index: 0,
            id: "call".into(),
        };
        assert!(target.active(&view));
        view.log_id = "restarted".into();
        assert!(!target.active(&view));
        view.log_id.clear();
        view.session = Some(Arc::new(RwLock::new(Session::new("session"))));
        assert!(!target.active(&view));
    }
}
