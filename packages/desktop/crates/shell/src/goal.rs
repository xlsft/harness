//! Session goal controls send explicit commands without consuming the user's draft.
use super::{Shell, attachments::Attachments, resource::Resource};
use gpui::{Context, Div, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_session::Session;
use harness_ui::{Theme, button, column, row};
use harness_wire::harness::agent::v1::{
    Goal, GoalState, SendUserMessageRequest, SendUserMessageResponse,
};
use uuid::Uuid;

#[derive(Default)]
pub(super) struct Controls {
    dismissed: Option<String>,
    pending: Resource<SendUserMessageResponse>,
    retry: Option<SendUserMessageRequest>,
}

#[derive(Clone, Copy)]
enum Action {
    Resume,
    Stop,
    Dismiss,
}

impl Action {
    fn available(self, state: GoalState) -> bool {
        match self {
            Self::Resume => matches!(state, GoalState::Paused | GoalState::CapReached),
            Self::Stop => state == GoalState::Active || Self::Resume.available(state),
            Self::Dismiss => state == GoalState::Met,
        }
    }

    fn label(self) -> (&'static str, &'static str) {
        match self {
            Self::Resume => ("goal-resume", tt("common.action.resume")),
            Self::Stop => ("goal-stop", tt("common.action.stop")),
            Self::Dismiss => ("goal-dismiss", tt("common.action.dismiss")),
        }
    }
}

impl Shell {
    fn goal_action(&mut self, action: Action, expected: &Goal, cx: &mut Context<Self>) {
        if self.goal.pending.loading() || self.busy() {
            return;
        }
        let Some(handle) = self.active.as_ref() else {
            return;
        };
        let Ok(session) = handle.read() else { return };
        if !session.writable()
            || session.goal() != Some(expected)
            || !action.available(expected.state())
            || self.selected.as_deref() != Some(session.id())
        {
            return;
        }
        let command = match action {
            Action::Resume => "/goal resume",
            Action::Stop => "/goal stop",
            Action::Dismiss => {
                self.goal.dismissed = Some(expected.started_at.clone());
                cx.notify();
                return;
            }
        };
        let content = Attachments::default().content(command.to_owned());
        let request = self
            .goal
            .retry
            .take()
            .filter(|previous| previous.session_id == session.id() && previous.content == content)
            .unwrap_or_else(|| SendUserMessageRequest {
                session_id: session.id().to_owned(),
                uuid: Uuid::new_v4().to_string(),
                content,
                ..Default::default()
            });
        drop(session);
        self.goal.retry = Some(request.clone());
        let service = self.service();
        self.goal.pending.load_then(
            cx,
            |shell| &mut shell.goal.pending,
            async move { service.send_user_message(request).await },
            |shell, _| shell.goal.retry = None,
        );
    }

    pub(super) fn goal_banner(
        &self,
        session: &Session,
        theme: Theme,
        cx: &Context<Self>,
    ) -> Option<Div> {
        let goal = session.goal()?;
        let state = match goal.state() {
            GoalState::Active => tt("session.goal.active"),
            GoalState::Paused => tt("session.goal.paused"),
            GoalState::CapReached => tt("session.goal.exhausted"),
            GoalState::Met if self.goal.dismissed.as_ref() != Some(&goal.started_at) => {
                tt("session.goal.met")
            }
            _ => return None,
        };
        let summary = format_tt(
            "session.goal.progress",
            &[&state, &goal.turns, &goal.max_turns],
        );
        let labels = column()
            .min_w_0()
            .flex_1()
            .gap(px(2.))
            .child(div().text_color(theme.strong).child(summary))
            .child(div().truncate().child(goal.condition.clone()))
            .when(!goal.reason.is_empty(), |view| {
                view.child(
                    div()
                        .text_size(px(11.5))
                        .text_color(theme.muted)
                        .child(goal.reason.clone()),
                )
            })
            .when_some(self.goal.pending.error(), |view, error| {
                view.child(div().text_color(theme.bad).child(error.to_owned()))
            });
        let mut banner = row()
            .debug_selector(|| "session-goal".into())
            .items_start()
            .gap(px(10.))
            .border_1()
            .border_color(theme.line)
            .bg(theme.surface)
            .px(px(12.))
            .py(px(10.))
            .text_size(px(12.5))
            .text_color(theme.text)
            .child(labels);
        let expected = std::rc::Rc::new(goal.clone());
        for action in [Action::Resume, Action::Stop, Action::Dismiss] {
            if !action.available(goal.state()) {
                continue;
            }
            let (id, label) = action.label();
            let expected = expected.clone();
            banner = banner.child(
                div().debug_selector(move || id.into()).child(
                    button(id, label, theme)
                        .disabled(self.busy() || self.goal.pending.loading())
                        .on_click(cx.listener(move |shell, _, _, cx| {
                            shell.goal_action(action, &expected, cx)
                        })),
                ),
            );
        }
        Some(banner)
    }
}
