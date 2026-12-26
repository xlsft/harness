//! Inline validation and single-field patches for account-wide agent limits.

use super::Settings;
use gpui::{
    Context, Div, Entity, Focusable, KeyDownEvent, Subscription, Window, div, prelude::*, px,
};
use harness_input::{Submit, TextInput};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, button, column, pane};
use harness_wire::harness::agent::v1::{UpdateUserPreferencesRequest, UserPreferences};

#[derive(Clone, Copy)]
struct Limit {
    key: &'static str,
    label: &'static str,
    min: i32,
    max: i32,
    step: f64,
    value: fn(&UserPreferences) -> f64,
    patch: fn(f64) -> UpdateUserPreferencesRequest,
}

impl Limit {
    fn parse(self, text: &str) -> Option<f64> {
        let value = text.trim().parse::<f64>().ok()?;
        ((f64::from(self.min)..=f64::from(self.max)).contains(&value) && value % self.step == 0.)
            .then_some(value)
    }
}

fn limits() -> [Limit; 6] {
    macro_rules! count {
        ($key:ident, $label:expr, $max:literal) => {
            Limit {
                key: stringify!($key),
                label: $label,
                min: 1,
                max: $max,
                step: 1.,
                value: |prefs| f64::from(prefs.$key),
                patch: |value| UpdateUserPreferencesRequest {
                    $key: Some(value as i32),
                    ..Default::default()
                },
            }
        };
    }
    [
        count!(
            pr_monitor_wakes_per_hour,
            tt("settings.limits.autoFixHourlyWakes"),
            240
        ),
        count!(subagent_max_depth, tt("settings.limits.subagentDepth"), 5),
        count!(
            subagent_max_running,
            tt("settings.limits.concurrentAgents"),
            32
        ),
        count!(
            workflow_max_agents,
            tt("settings.limits.workflowAgents"),
            200
        ),
        Limit {
            // The wire sentinel 0 means all attempts, with five available in the picker.
            value: |prefs| {
                if prefs.best_of_n_parallel == 0 {
                    5.
                } else {
                    f64::from(prefs.best_of_n_parallel)
                }
            },
            ..count!(
                best_of_n_parallel,
                tt("settings.limits.parallelAttempts"),
                5
            )
        },
        Limit {
            key: "best_of_n_budget_usd",
            label: tt("settings.limits.attemptBudget"),
            min: 0,
            max: 1000,
            step: 0.5,
            value: |prefs| prefs.best_of_n_budget_usd,
            patch: |value| UpdateUserPreferencesRequest {
                best_of_n_budget_usd: Some(value),
                ..Default::default()
            },
        },
    ]
}

pub(super) struct Edit {
    limit: Limit,
    input: Entity<TextInput>,
    invalid: bool,
    _submit: Subscription,
    _blur: Subscription,
}

impl Settings {
    fn edit_limit(&mut self, limit: Limit, window: &mut Window, cx: &mut Context<Self>) {
        if self.preferences.loading() {
            return;
        }
        let Some(prefs) = self.preferences.data() else {
            return;
        };
        let input = cx.new(|cx| {
            let mut input = TextInput::single_line(limit.label, window, cx);
            input.set_value((limit.value)(prefs).to_string(), window, cx);
            input
        });
        let focus = input.read(cx).focus_handle(cx);
        self.edit = Some(Edit {
            limit,
            invalid: false,
            _submit: cx.subscribe(&input, |this, _, _: &Submit, cx| this.submit_limit(cx)),
            _blur: cx.on_blur(&focus, window, |this, _, cx| this.submit_limit(cx)),
            input,
        });
        focus.focus(window);
        cx.notify();
    }

    fn submit_limit(&mut self, cx: &mut Context<Self>) {
        let Some(edit) = self.edit.as_mut() else {
            return;
        };
        let limit = edit.limit;
        let Some(value) = limit.parse(edit.input.read(cx).value()) else {
            edit.invalid = true;
            cx.notify();
            return;
        };
        self.edit = None;
        cx.notify();
        if self
            .preferences
            .data()
            .is_some_and(|prefs| (limit.value)(prefs) != value)
        {
            self.load_preferences(Some((limit.patch)(value)), cx);
        }
    }

    pub(super) fn limits(
        &self,
        prefs: &UserPreferences,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> Div {
        let mut body = column().min_w_0().flex_none();
        for limit in limits() {
            if limit.key == "subagent_max_depth" {
                body = body.child(pane::section(tt("agents.title"), theme));
            }
            if let Some(edit) = self
                .edit
                .as_ref()
                .filter(|edit| edit.limit.key == limit.key)
            {
                let field = div()
                    .id(limit.key)
                    .w(px(112.))
                    .child(edit.input.clone())
                    .on_key_down(cx.listener(|this, event: &KeyDownEvent, _, cx| {
                        if event.keystroke.key == "escape" {
                            this.edit = None;
                            cx.stop_propagation();
                            cx.notify();
                        }
                    }));
                body = body.child(pane::setting(limit.label, field, theme)).when(
                    edit.invalid,
                    |body| {
                        body.child(div().text_color(theme.bad).child(format_tt(
                            "common.validation.numberRange",
                            &[&limit.min, &limit.max],
                        )))
                    },
                );
            } else {
                body = body.child(pane::setting(
                    limit.label,
                    button(limit.key, (limit.value)(prefs).to_string(), theme)
                        .disabled(self.preferences.loading())
                        .on_click(cx.listener(move |this, _, window, cx| {
                            this.edit_limit(limit, window, cx)
                        })),
                    theme,
                ));
            }
        }
        body
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numeric_fields_respect_bounds_and_explicit_zero() {
        for limit in limits() {
            assert!(limit.parse(&limit.min.to_string()).is_some());
            assert!(limit.parse(&limit.max.to_string()).is_some());
            assert!(limit.parse(&(limit.max + 1).to_string()).is_none());
            assert!(limit.parse("0.25").is_none());
            assert!(limit.parse("NaN").is_none());
        }
        let budget = limits()[5];
        assert_eq!(budget.parse(" 0.5 "), Some(0.5));
        assert_eq!(
            (budget.patch)(0.),
            UpdateUserPreferencesRequest {
                best_of_n_budget_usd: Some(0.),
                ..Default::default()
            }
        );
        let running = limits()[2];
        assert_eq!(
            (running.patch)(32.),
            UpdateUserPreferencesRequest {
                subagent_max_running: Some(32),
                ..Default::default()
            }
        );
    }
}
