use super::{Attempt, AttemptState, Pane, Session, Shell};
use gpui::{Context, Div, Rgba, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, button, row};
use harness_wire::harness::agent::v1::AttemptCheck;

pub(super) fn state(a: &Attempt) -> String {
    match a.state() {
        AttemptState::Pending => tt("attempts.state.pending"),
        AttemptState::Running => tt("common.status.working"),
        AttemptState::Idle => tt("attempts.state.idle"),
        AttemptState::Failed if !a.error.is_empty() => {
            return format_tt("attempts.state.error", &[&a.error]);
        }
        AttemptState::Failed => tt("common.status.failed"),
        AttemptState::Discarding => tt("attempts.state.removing"),
        AttemptState::Discarded => tt("attempts.state.removed"),
        AttemptState::Unspecified => tt("common.status.unknown"),
    }
    .into()
}

pub(super) fn check(c: &AttemptCheck, theme: Theme) -> (String, Rgba) {
    if c.refused {
        (tt("attempts.check.refused").into(), theme.bad)
    } else if c.timed_out {
        (tt("attempts.check.timeout").into(), theme.bad)
    } else if c.exit_code != 0 {
        (
            format_tt("attempts.check.failure", &[&c.exit_code]),
            theme.bad,
        )
    } else {
        (tt("attempts.check.success").into(), theme.ok)
    }
}

impl Shell {
    pub(crate) fn attempt_banner(
        &self,
        session: &Session,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> Option<Div> {
        let attempt = session
            .info()
            .filter(|info| !info.remote)?
            .attempt
            .as_ref()?;
        let id = attempt.group_id.clone();
        let count = if attempt.count > 0 {
            attempt.count.to_string()
        } else {
            "?".into()
        };
        Some(
            row()
                .gap_2()
                .border_1()
                .border_color(theme.line)
                .bg(theme.surface)
                .px(px(12.))
                .py(px(6.))
                .text_size(px(12.))
                .text_color(theme.muted)
                .child(format_tt(
                    "attempts.position",
                    &[&attempt.index.saturating_add(1), &count],
                ))
                .when_some(
                    session
                        .attempt_check()
                        .filter(|c| c.group_id == id && c.index == attempt.index),
                    |row, c| {
                        let (text, color) = check(c, theme);
                        row.child(div().text_color(color).child(text))
                    },
                )
                .child(div().flex_1())
                .child(
                    button("compare-attempts", tt("attempts.title"), theme)
                        .color(theme.accent)
                        .hit_size(20.)
                        .on_click(cx.listener(move |this, _, window, cx| {
                            this.open_target(Pane::Attempts, &id, window, cx)
                        })),
                ),
        )
    }
}
