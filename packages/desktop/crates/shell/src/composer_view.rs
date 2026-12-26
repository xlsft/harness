use gpui::{Context, Div, Focusable, Window, div, prelude::*, px};
use harness_locales::tt;
use harness_session::Session;
use harness_ui::{
    Theme, button, column, icon, icon_button, keycap, primary_shortcut, row, tooltip,
};
use harness_wire::harness::{
    agent::v1::{
        InitializeResponse, PermissionMode, RemoveQueuedMessageRequest, SessionFeature, SessionInfo,
    },
    llm::v1::{Effort, content_block::Block},
};

use super::{Command, Shell, folder::Picker};

impl Shell {
    pub(super) fn composer(
        &self,
        session: Option<&Session>,
        theme: Theme,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Div {
        let mut view = column().w_full().flex_none().pb(px(11.)).gap(px(7.));
        if let Some(active) = session {
            if !active.writable() {
                return view
                    .py_4()
                    .text_color(theme.muted)
                    .child(if active.caught_up() {
                        tt("Read-only session")
                    } else {
                        tt("Restoring session…")
                    });
            }
            view = view
                .children(self.link_notice(theme, cx))
                .children(self.render_decision(active, theme, cx));
            if !active.queued().is_empty() {
                view = view.child(self.queued_messages(active, theme, cx));
            }
        }
        view.child(self.message_box(session, theme, window, cx))
            .child(self.composer_footer(session, theme, cx))
    }

    fn queued_messages(
        &self,
        session: &Session,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> impl IntoElement {
        column()
            .id("queued")
            .overflow_y_scroll()
            .max_h(px(96.))
            .children(session.queued().iter().enumerate().map(|(i, message)| {
                let request = RemoveQueuedMessageRequest {
                    session_id: session.id().to_owned(),
                    uuid: message.uuid.clone(),
                };
                let text = message
                    .content
                    .iter()
                    .find_map(|block| match block.block.as_ref()? {
                        Block::Text(content) => Some(content.text.clone()),
                        _ => None,
                    })
                    .unwrap_or_else(|| tt("Attachment").into());
                row()
                    .gap_2()
                    .child(div().text_color(theme.muted).child(tt("Queued")))
                    .child(div().flex_1().truncate().child(text))
                    .child(
                        button(("withdraw", i), tt("Withdraw"), theme)
                            .disabled(self.busy())
                            .on_click(cx.listener(move |this, _, _, cx| {
                                this.resolve(Command::Withdraw(request.clone()), cx)
                            })),
                    )
            }))
    }

    fn message_box(
        &self,
        session: Option<&Session>,
        theme: Theme,
        window: &Window,
        cx: &mut Context<Self>,
    ) -> Div {
        let editor = self.editor.read(cx);
        let focused = editor.focus_handle(cx).is_focused(window);
        let running = session.filter(|active| active.turn_running());
        let sending = self.drafts.sending();
        let enabled = self.can_send(session, cx);
        let label = if sending {
            tt("Sending…")
        } else if editor.value().trim().is_empty() {
            tt("Enter a message")
        } else if !enabled {
            tt("Busy. Try again.")
        } else if running.is_some() {
            tt("Queue")
        } else {
            tt("Send")
        };
        let mut field = row()
            .debug_selector(|| "composer".into())
            .w_full()
            .min_h(px(44.))
            .gap(px(4.))
            .px(px(8.))
            .py(px(7.))
            .bg(theme.surface)
            .border_1()
            .border_color(if focused {
                theme.divider
            } else {
                theme.line_strong
            })
            .rounded(px(10.))
            .child(
                icon_button(
                    "add",
                    "plus",
                    tt("Attachments are not available in this build."),
                    theme,
                )
                .disabled(true),
            )
            .child(div().flex_1().min_w_0().child(self.editor.clone()));
        if running.is_none() && !editor.value().contains('\n') {
            field = field.child(
                icon_button(
                    "voice",
                    "mic",
                    tt("Dictation is not available in this build."),
                    theme,
                )
                .disabled(true),
            );
        }
        if running.is_none() || !editor.value().trim().is_empty() {
            field = field.child(
                icon_button("send", if sending { "loading" } else { "up" }, label, theme)
                    .primary()
                    .disabled(!enabled)
                    .on_click(cx.listener(|this, _, _, cx| this.send(cx))),
            );
        }
        if let Some(active) = running {
            let id = active.id().to_owned();
            field = field.child(
                icon_button("interrupt", "stop", tt("Stop turn"), theme)
                    .disabled(self.busy())
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.resolve(Command::Interrupt(id.clone()), cx)
                    })),
            );
        }
        field
    }

    fn composer_footer(
        &self,
        session: Option<&Session>,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> Div {
        let mut left = row().flex_1().min_w_0().overflow_hidden().gap(px(10.));
        if let Some(active) = session {
            if !active.turn_running() {
                left = left.child(key_hint(keycap("↵", theme), tt("send")));
            }
            left = left.child(key_hint(primary_shortcut("↵", theme), tt("queue")));
        } else {
            left = left
                .child(
                    row()
                        .gap(px(5.))
                        .flex_none()
                        .child(icon("monitor", 14., theme.muted))
                        .child(tt("This computer")),
                )
                .child(self.folder_picker(Picker::Compact, theme, cx));
        }
        let info = session.and_then(Session::info);
        let (model, effort, mode) = labels(self.profile.as_deref(), info);
        row()
            .w_full()
            .h(px(24.))
            .gap(px(12.))
            .px(px(8.))
            .text_size(px(11.5))
            .text_color(theme.muted)
            .whitespace_nowrap()
            .child(left)
            .when(!model.is_empty(), |view| {
                view.child(
                    div()
                        .id("composer-model")
                        .truncate()
                        .max_w(px(240.))
                        .tooltip(tooltip(model.to_owned()))
                        .child(model.to_owned()),
                )
            })
            .when(!effort.is_empty(), |view| {
                view.child(div().truncate().child(effort.to_owned()))
            })
            .when(!mode.is_empty(), |view| {
                view.child(
                    row()
                        .gap(px(5.))
                        .child(icon("shield", 13., theme.muted))
                        .child(mode.to_owned()),
                )
            })
    }
}

fn key_hint(keys: Div, label: &'static str) -> Div {
    row().gap(px(4.)).flex_none().child(keys).child(label)
}

fn labels<'a>(
    profile: Option<&'a InitializeResponse>,
    info: Option<&'a SessionInfo>,
) -> (&'a str, &'a str, &'a str) {
    if let Some(agent) = info.and_then(|i| i.acp.as_ref()) {
        let model = agent.models.iter().find(|m| m.id == agent.current_model_id);
        let effort = agent
            .efforts
            .iter()
            .find(|e| e.id == agent.current_effort_id);
        let mode = agent.modes.iter().find(|m| m.id == agent.current_mode_id);
        return (
            model.map_or(&agent.current_model_id, |m| &m.name),
            effort.map_or(&agent.current_effort_id, |e| &e.name),
            mode.map_or(&agent.current_mode_id, |m| &m.name),
        );
    }
    let id = info
        .map(|i| i.model.as_str())
        .or_else(|| profile.map(|p| p.default_model.as_str()))
        .unwrap_or_default();
    let model = profile.and_then(|p| p.models.iter().find(|m| m.id == id));
    let name = model
        .map(|m| m.display_name.as_str())
        .filter(|name| !name.is_empty())
        .unwrap_or(id);
    let (default, current) = match info {
        Some(info)
            if info
                .unsupported_features
                .contains(&(SessionFeature::Effort as i32)) =>
        {
            (Effort::Unspecified, "")
        }
        Some(info) => (Effort::Unspecified, info.effort.as_str()),
        None => (model.map(|m| m.default_effort()).unwrap_or_default(), ""),
    };
    let effort = match (default, current) {
        (Effort::Low, _) | (_, "low") => tt("Low"),
        (Effort::Medium, _) | (_, "medium") => tt("Medium"),
        (Effort::High, _) | (_, "high") => tt("High"),
        (Effort::Xhigh, _) | (_, "xhigh") => tt("Extra high"),
        (Effort::Max, _) | (_, "max") => tt("Max"),
        (Effort::Unspecified, other) => other,
    };
    let mode = match info.map(SessionInfo::permission_mode).unwrap_or_default() {
        PermissionMode::Unspecified | PermissionMode::Default => tt("Ask"),
        PermissionMode::AcceptEdits => tt("Accept edits"),
        PermissionMode::Plan => tt("Plan"),
        PermissionMode::DontAsk => tt("Don't ask"),
        PermissionMode::BypassPermissions => tt("Bypass"),
        PermissionMode::Auto => tt("Auto"),
    };
    (name, effort, mode)
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_wire::harness::agent::v1::{AcpSessionState, ModelInfo};

    #[test]
    fn defaults_come_from_the_selected_catalog_entry() {
        let profile = InitializeResponse {
            default_model: "m".into(),
            models: vec![ModelInfo {
                id: "m".into(),
                display_name: "Selected".into(),
                default_effort: Effort::High as i32,
                ..Default::default()
            }],
            ..Default::default()
        };
        assert_eq!(
            labels(Some(&profile), None),
            ("Selected", tt("High"), tt("Ask"))
        );
        let info = SessionInfo {
            model: "m".into(),
            effort: "low".into(),
            permission_mode: PermissionMode::Plan as i32,
            ..Default::default()
        };
        assert_eq!(
            labels(Some(&profile), Some(&info)),
            ("Selected", tt("Low"), tt("Plan"))
        );
    }

    #[test]
    fn agent_specific_choices_are_never_replaced_with_harness_defaults() {
        let info = SessionInfo {
            acp: Some(AcpSessionState {
                current_model_id: "agent".into(),
                current_mode_id: "manual".into(),
                current_effort_id: "custom".into(),
                ..Default::default()
            }),
            ..Default::default()
        };
        assert_eq!(labels(None, Some(&info)), ("agent", "custom", "manual"));
    }
}
