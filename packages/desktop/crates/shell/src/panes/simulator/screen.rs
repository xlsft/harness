use super::Simulator;
use chrono::{DateTime, Utc};
use gpui::{
    Context, KeyDownEvent, MouseButton, MouseDownEvent, MouseUpEvent, Timer, div, prelude::*, px,
};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, tooltip};
use harness_wire::harness::agent::v1::SimulatorActivity;
use std::time::Duration;

const ACTIVITY_MS: i64 = 4000;

fn remaining(
    activity: &SimulatorActivity,
    timestamp: &str,
    selected: &str,
    now: i64,
) -> Option<i64> {
    if activity.udid != selected || activity.action.is_empty() {
        return None;
    }
    let at = DateTime::parse_from_rfc3339(timestamp)
        .ok()?
        .timestamp_millis();
    let elapsed = (now - at).max(0);
    (elapsed < ACTIVITY_MS).then_some(ACTIVITY_MS - elapsed)
}

impl Simulator {
    fn activity(&mut self, cx: &mut Context<Self>) -> Option<String> {
        let session = self.ctx.session.as_ref()?.read().ok()?;
        let (activity, timestamp) = session.simulator_activity()?;
        let now = Utc::now().timestamp_millis();
        let delay = remaining(activity, timestamp, &self.selected, now)?;
        let deadline = now + delay;
        if self
            .activity_timer
            .as_ref()
            .is_none_or(|(at, _)| *at != deadline)
        {
            let task = cx.spawn(async move |owner, cx| {
                Timer::after(Duration::from_millis(delay as u64)).await;
                let _ = owner.update(cx, |this, cx| {
                    this.activity_timer = None;
                    cx.notify();
                });
            });
            self.activity_timer = Some((deadline, task));
        }
        Some(format_tt("simulator.status.agent", &[&activity.action]))
    }

    pub(super) fn screen(&mut self, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::current();

        let up = || cx.listener(|this, event: &MouseUpEvent, _, cx| this.up(event.position, cx));
        let stage =
            self.surface
                .stage("simulator-screen", &self.focus)
                .tooltip(tooltip(tt("simulator.screen.instructions")))
                .on_mouse_down(
                    MouseButton::Left,
                    cx.listener(|this, event: &MouseDownEvent, window, _| {
                        this.focus.focus(window);
                        this.down(event.position);
                    }),
                )
                .on_mouse_up(MouseButton::Left, up())
                .on_mouse_up_out(MouseButton::Left, up())
                .on_key_down(cx.listener(|this, event: &KeyDownEvent, _, cx| {
                    this.type_key(&event.keystroke, cx)
                }));
        div()
            .relative()
            .min_h_0()
            .flex_1()
            .overflow_hidden()
            .p(px(12.))
            .child(stage)
            .when_some(self.activity(cx), |screen, label| {
                screen.child(
                    div()
                        .absolute()
                        .top(px(12.))
                        .left(px(12.))
                        .border_1()
                        .border_color(theme.line)
                        .border_l_2()
                        .child(
                            div()
                                .absolute()
                                .left(px(-2.))
                                .top_0()
                                .bottom_0()
                                .w(px(2.))
                                .bg(theme.accent),
                        )
                        .bg(theme.surface)
                        .px(px(8.))
                        .py(px(4.))
                        .text_size(px(11.5))
                        .text_color(theme.muted)
                        .child(label),
                )
            })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn activity_ignores_another_device_stale_replay_and_completion() {
        let mut action = SimulatorActivity {
            udid: "a".into(),
            action: "Tap".into(),
        };
        let at = "1970-01-01T00:00:00Z";
        assert_eq!(remaining(&action, at, "a", 3999), Some(1));
        assert_eq!(remaining(&action, at, "a", 4000), None);
        assert_eq!(remaining(&action, at, "b", 0), None);
        assert_eq!(remaining(&action, "", "a", 0), None);
        action.action.clear();
        assert_eq!(remaining(&action, at, "a", 0), None);
    }
}
