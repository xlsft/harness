use gpui::{Context, Div, Rgba, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{
    Diff, Theme, column, copy_button, icon, icon_button, mono, panel, row, spinner, tooltip,
};
use harness_wire::harness::agent::v1::SubagentState;
use harness_workspace::{Command, Icon, ToolCall};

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
            SubagentState::Queued | SubagentState::Unspecified => {
                (tt("common.status.queued"), theme.muted)
            }
            SubagentState::Running => (tt("common.status.running"), theme.accent),
            SubagentState::Finished => (tt("common.status.completed"), theme.muted),
            SubagentState::Failed => (tt("common.status.failed"), theme.bad),
            SubagentState::Stopped | SubagentState::Interrupted => {
                (tt("common.status.interrupted"), theme.warn)
            }
        };
    }
    match call.finished {
        Some(result) if result.interrupted => (tt("common.status.interrupted"), theme.warn),
        Some(result) if result.is_error => (tt("common.status.failed"), theme.bad),
        Some(result) if result.background.is_some() => (tt("common.status.background"), theme.cyan),
        Some(_) => (tt("common.status.completed"), theme.muted),
        None if call.started.is_some() => (tt("common.status.running"), theme.accent),
        None => (tt("common.status.pending"), theme.muted),
    }
}

fn patch(call: ToolCall<'_>, icon: Icon, body: Option<&str>) -> Option<Diff> {
    let result = call.finished?;
    if icon != Icon::Diff || result.is_error || result.interrupted || result.background.is_some() {
        return None;
    }
    Diff::parse(body?)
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
        let mut images = crate::preview::images(call).peekable();
        let has_images = images.peek().is_some();
        let mut diff = patch(call, card.icon, card.body.as_deref());
        if (self.verbose || !self.timeline.parallel.contains_key(id))
            && card.warning.is_none()
            && card.actions.is_empty()
            && !has_images
            && let Some(patch) = diff.take()
        {
            return div()
                .min_w_0()
                .child(patch.inline(("diff", index), card.title, theme));
        }
        let (label, color) = status(call, theme);
        let Some(session) = self.session.as_ref() else {
            return div();
        };
        let target = Target {
            session: Arc::downgrade(session),
            log_id: self.log_id.clone(),
            index,
            id: id.to_owned(),
        };
        let open = self.verbose != self.toggled.contains(id);
        let running = call.started.is_some() && call.finished.is_none();
        let expandable = card.body.is_some() || has_images;
        let title = row()
            .id(("disclosure", index))
            .flex_1()
            .min_w_0()
            .gap(px(9.))
            .pl(px(12.))
            .py(px(7.))
            .when(expandable, |view| {
                let target = target.clone();
                view.cursor_pointer()
                    .tooltip(tooltip(if open {
                        tt("transcript.tool.collapseOutput")
                    } else {
                        tt("transcript.tool.expandOutput")
                    }))
                    .on_click(cx.listener(move |this, _, _, cx| {
                        if !target.active(this) {
                            return;
                        }
                        if !this.toggled.remove(&target.id) {
                            this.toggled.insert(target.id.clone());
                        }
                        this.list.splice(index..index + 1, 1);
                        cx.notify();
                    }))
            })
            .child(if running {
                spinner(("active", index), 14., theme.accent).into_any_element()
            } else {
                icon(card.icon.name(), 14., theme.muted).into_any_element()
            })
            .child(
                column()
                    .flex_1()
                    .min_w_0()
                    .gap(px(2.))
                    .child(
                        div()
                            .truncate()
                            .text_color(theme.strong)
                            .child(card.title.clone()),
                    )
                    .when_some(card.warning, |title, text| {
                        title.child(warning(text, theme))
                    }),
            )
            .child(match &diff {
                Some(patch) => patch.stats(theme),
                None => div()
                    .flex_none()
                    .text_size(px(10.5))
                    .text_color(color)
                    .child(label),
            })
            .when(expandable, |view| {
                view.child(icon(if open { "down" } else { "right" }, 13., theme.muted))
            });
        let mut header = row()
            .min_w_0()
            .gap(px(9.))
            .pr(px(12.))
            .text_size(px(12.5))
            .line_height(px(18.))
            .text_color(theme.muted)
            .when(expandable, |view| view.hover(|view| view.bg(theme.hover)))
            .child(title);
        if open
            && diff.is_none()
            && let Some(output) = &card.body
        {
            let text = output.clone();
            header = header.child(copy_button(
                ("copy-output", index),
                "clipboard",
                tt("common.action.copyText"),
                theme,
                move || text.clone(),
            ));
        }
        for command in card.actions {
            let (glyph, label) = match command {
                Command::BackgroundToolCall => {
                    ("background", tt("transcript.tool.moveToBackground"))
                }
                Command::InterruptTurn => ("stop", tt("session.turn.interrupt")),
                #[cfg(target_os = "macos")]
                Command::OpenFile => ("folder", tt("common.action.revealInFinder")),
                #[cfg(not(target_os = "macos"))]
                Command::OpenFile => ("folder", tt("common.action.revealInFolder")),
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
        if open && let Some(patch) = diff {
            view = view.child(div().p(px(8.)).child(patch.inline(
                ("diff", index),
                card.title,
                theme,
            )));
        } else if open && let Some(body) = card.body {
            view = view.child(
                div()
                    .id(("tool-output", index))
                    .max_h(px(360.))
                    .overflow_scroll()
                    .whitespace_nowrap()
                    .border_t_1()
                    .border_color(theme.line)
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
    fn only_successful_declared_diffs_replace_text_output() {
        let body = Some("@@ -1 +1 @@\n-old\n+new\n");
        let mut result = harness_wire::harness::agent::v1::ToolCallFinished::default();
        let call = ToolCall {
            finished: Some(&result),
            ..Default::default()
        };
        assert!(patch(call, Icon::Diff, body).is_some());
        assert!(patch(call, Icon::Tool, body).is_none());
        assert!(patch(call, Icon::Diff, Some("@@ -1 +1 @@\n-old\n…")).is_none());
        result.is_error = true;
        let failed = ToolCall {
            finished: Some(&result),
            ..Default::default()
        };
        assert!(patch(failed, Icon::Diff, body).is_none());
    }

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
        assert_eq!(status(call, Theme::dark()).0, tt("common.status.running"));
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
