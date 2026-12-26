use super::{
    Action, Scheduled,
    timing::{self, when},
};
use chrono::DateTime;
use gpui::{Context, Div, SharedString, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_ui::{
    Theme, button, column, copy_button, icon, icon_button, list_action, pane, panel, row, tooltip,
};
use harness_wire::harness::agent::v1::{
    ListSchedulesResponse, Schedule, ScheduleOrigin, ScheduleRun, ScheduleRunSource,
    ScheduleRunStatus, ScheduleTriggerKind,
};

pub(super) fn name(schedule: &Schedule) -> String {
    if !schedule.name.trim().is_empty() {
        return schedule.name.trim().to_owned();
    }
    let prompt: String = schedule
        .prompt
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(60)
        .collect();
    if prompt.is_empty() {
        return schedule.id.clone();
    }
    prompt
}

fn ordered(list: &[Schedule]) -> Vec<&Schedule> {
    let mut rows: Vec<_> = list.iter().collect();
    rows.sort_by_cached_key(|s| {
        (
            s.done,
            DateTime::parse_from_rfc3339(&s.next_run_at)
                .map_or(i64::MAX, |date| date.timestamp_millis()),
            s.created_at.as_str(),
        )
    });
    rows
}

fn state(s: &Schedule) -> String {
    if s.needs_trust {
        return tt("Waiting for your approval").into();
    }
    if s.done {
        return tt("Done").into();
    }
    if s.paused {
        return tt("Paused").into();
    }
    if !s.next_run_at.is_empty() {
        return format_tt("Next {0}", &[&when(&s.next_run_at)]);
    }
    tt("Waiting for its trigger").into()
}

fn machine(s: &Schedule) -> String {
    if s.this_device {
        return if s.device_local {
            tt("This machine only")
        } else {
            tt("Runs on this machine")
        }
        .into();
    }
    if s.device_name.is_empty() {
        return tt("Runs on another machine").into();
    }
    format_tt("Runs on {0}", &[&s.device_name])
}

fn status(run: &ScheduleRun, theme: Theme) -> Div {
    let (label, color) = match run.status() {
        ScheduleRunStatus::Running => (tt("Running"), theme.accent),
        ScheduleRunStatus::Succeeded => (tt("Finished"), theme.ok),
        ScheduleRunStatus::Failed => (tt("Failed"), theme.bad),
        ScheduleRunStatus::Interrupted => (tt("Interrupted"), theme.muted),
        ScheduleRunStatus::Skipped => (tt("Skipped"), theme.muted),
        ScheduleRunStatus::Missed => (tt("Missed"), theme.warn),
        ScheduleRunStatus::NeedsInput => (tt("Needs your input"), theme.warn),
        ScheduleRunStatus::Started => (tt("Handed to the agent"), theme.muted),
        ScheduleRunStatus::Unspecified => ("", theme.muted),
    };
    div().text_color(color).child(label)
}

fn source(run: &ScheduleRun) -> String {
    let source = match run.source() {
        ScheduleRunSource::Time => tt("on time"),
        ScheduleRunSource::CatchUp => tt("caught up after downtime"),
        ScheduleRunSource::Manual => tt("run by hand"),
        ScheduleRunSource::File => tt("files changed"),
        ScheduleRunSource::Webhook => tt("webhook"),
        ScheduleRunSource::Unspecified => "",
    };
    [when(&run.started_at).as_str(), source, &run.device_name]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" · ")
}

impl Scheduled {
    pub(super) fn list(
        &self,
        frame: Div,
        data: &ListSchedulesResponse,
        theme: Theme,
        cx: &Context<Self>,
    ) -> Div {
        let can_create = data.synced && !self.busy();
        let toolbar = pane::toolbar(theme)
            .children(
                [(false, tt("Yours")), (true, tt("Templates"))].map(|(templates, label)| {
                    pane::tab(
                        ("schedule-tab", templates as usize),
                        label,
                        self.templates == templates,
                        theme,
                    )
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.templates = templates;
                        cx.notify();
                    }))
                }),
            )
            .child(div().flex_1())
            .child(
                icon_button("refresh-schedules", "refresh", tt("Refresh"), theme)
                    .disabled(self.busy())
                    .on_click(cx.listener(|this, _, _, cx| this.refresh(cx))),
            )
            .child(
                button("new-schedule", tt("New task"), theme)
                    .primary()
                    .disabled(!can_create)
                    .on_click(
                        cx.listener(|this, _, window, cx| this.edit(None, false, window, cx)),
                    ),
            );
        let mut body = pane::body("schedule-list", theme)
            .child(div().text_color(theme.muted).child(tt(
                "Scheduled tasks run on the server with read-only tools.",
            )))
            .when(!data.synced, |body| {
                body.child(tt("Connect a server to schedule tasks."))
            })
            .when(!data.enabled, |body| {
                body.child(
                    row()
                        .gap(px(8.))
                        .child(div().flex_1().child(tt(
                            "Automatic runs are disabled. You can still view run history.",
                        )))
                        .child(
                            button("schedule-enable", tt("Enable"), theme)
                                .disabled(self.busy())
                                .on_click(cx.listener(|this, _, _, cx| this.enable(cx))),
                        ),
                )
            });
        if !self.templates {
            if data.schedules.is_empty() {
                body = body.child(
                    pane::empty(
                        "clock",
                        tt("No scheduled tasks yet."),
                        tt("Start from a template below or set up a task manually."),
                        theme,
                    )
                    .flex_none()
                    .child(
                        button("schedule-manual", tt("Set up manually"), theme)
                            .disabled(!can_create)
                            .on_click(cx.listener(|this, _, window, cx| {
                                this.edit(None, false, window, cx)
                            })),
                    ),
                );
            } else {
                body = body.child(
                    panel(theme).flex_none().children(
                        ordered(&data.schedules)
                            .into_iter()
                            .map(|s| self.task(s, data.synced, theme, cx)),
                    ),
                );
            }
        }
        if self.templates || data.schedules.is_empty() {
            let template = row()
                .id("schedule-template")
                .p(px(8.))
                .gap(px(12.))
                .rounded(px(6.))
                .items_start()
                .child(icon("tasks", 16., theme.text))
                .child(
                    column()
                        .flex_1()
                        .gap(px(4.))
                        .text_size(px(12.))
                        .text_color(theme.muted)
                        .child(
                            div()
                                .text_color(theme.strong)
                                .text_size(px(13.))
                                .child(tt("Issue triage")),
                        )
                        .child(tt(
                            "Sort new issues by kind and urgency and suggest who should take them.",
                        ))
                        .child(timing::cron_text(timing::TRIAGE)),
                );
            body = body.child(template.when(can_create, |item| {
                list_action(item, theme)
                    .on_click(cx.listener(|this, _, window, cx| this.edit(None, true, window, cx)))
            }));
        }
        frame.child(toolbar).child(body)
    }

    fn task(&self, s: &Schedule, synced: bool, theme: Theme, cx: &Context<Self>) -> Div {
        let trigger = s.trigger.as_ref();
        let webhook = trigger.filter(|t| t.kind() == ScheduleTriggerKind::Webhook);
        let mut timing = trigger.map_or_else(|| tt("No trigger").to_owned(), timing::trigger_text);
        if !s.cwd.is_empty() {
            timing.push_str(" · ");
            timing.push_str(&s.cwd);
        }
        let origin = match s.origin() {
            ScheduleOrigin::Loop => "/loop",
            ScheduleOrigin::Wakeup => tt("wake-up"),
            _ => "",
        };
        let details = column()
            .min_w_0()
            .gap(px(2.))
            .flex_1()
            .text_color(theme.muted)
            .text_size(px(11.))
            .child(
                row()
                    .gap(px(6.))
                    .flex_wrap()
                    .child(
                        div()
                            .text_size(px(12.5))
                            .text_color(theme.strong)
                            .child(name(s)),
                    )
                    .when(!origin.is_empty(), |view| view.child(origin))
                    .child(state(s)),
            )
            .child(
                row()
                    .gap(px(6.))
                    .child(icon("clock", 11., theme.muted))
                    .child(
                        div()
                            .id("trigger")
                            .tooltip(tooltip(timing.clone()))
                            .truncate()
                            .child(timing),
                    ),
            )
            .child(row().gap(px(4.)).flex_wrap().child(machine(s)).when_some(
                s.last_run.as_ref(),
                |view, run| {
                    view.child(format_tt("last run {0}:", &[&when(&run.started_at)]))
                        .child(status(run, theme))
                },
            ))
            .when(!s.problem.is_empty(), |view| {
                view.child(div().text_color(theme.warn).child(s.problem.clone()))
            });
        let mut item = column()
            .id(SharedString::from(format!("schedule-{}", s.id)))
            .p(px(10.))
            .gap(px(6.))
            .border_b_1()
            .border_color(theme.line)
            .child(
                row()
                    .items_start()
                    .gap(px(12.))
                    .when(s.paused || s.done, |view| view.opacity(0.7))
                    .child(icon(
                        if webhook.is_some() { "hook" } else { "clock" },
                        16.,
                        theme.muted,
                    ))
                    .child(details),
            );
        let action_button = |action: Action, glyph: &'static str| {
            let id = s.id.clone();
            let label = if action == Action::Run && !synced {
                tt("Connect a server to schedule tasks.").to_owned()
            } else if action == Action::Run && !s.problem.is_empty() {
                s.problem.clone()
            } else {
                action.label().to_owned()
            };
            icon_button(glyph, glyph, label, theme)
                .hit_size(26.)
                .disabled(self.busy() || !action.available(s, synced))
                .on_click(cx.listener(move |this, _, window, cx| this.act(action, &id, window, cx)))
        };
        let id = s.id.clone();
        let expanded = self.expanded.as_deref() == Some(&id);
        let mut actions = row().flex_wrap().gap(px(2.)).justify_end();
        if s.needs_trust {
            let id = id.clone();
            actions = actions.child(
                button("trust", Action::Trust.label(), theme)
                    .primary()
                    .disabled(self.busy())
                    .on_click(cx.listener(move |this, _, window, cx| {
                        this.act(Action::Trust, &id, window, cx)
                    })),
            );
        }
        actions = actions
            .child(action_button(Action::Run, "play"))
            .when(!s.done, |view| {
                view.child(if s.paused {
                    action_button(Action::Resume, "reload")
                } else {
                    action_button(Action::Pause, "stop")
                })
            });
        if s.session_id.is_empty() {
            let id = id.clone();
            actions = actions.child(
                icon_button("edit", "edit", tt("Edit"), theme)
                    .hit_size(26.)
                    .disabled(self.busy())
                    .on_click(cx.listener(move |this, _, window, cx| {
                        this.edit(Some(&id), false, window, cx)
                    })),
            );
        }
        actions = actions
            .child(
                icon_button("history", "history", tt("History"), theme)
                    .hit_size(26.)
                    .selected(expanded)
                    .on_click(cx.listener(move |this, _, _, cx| this.toggle_history(&id, cx))),
            )
            .child(action_button(Action::Delete, "trash").color(theme.bad));
        item = item.child(actions);
        if let Some(trigger) = webhook.filter(|t| !t.webhook_url.is_empty()) {
            let url = trigger.webhook_url.clone();
            let id = s.id.clone();
            item = item.child(
                row()
                    .gap(px(6.))
                    .child(div().flex_1().truncate().child(url.clone()))
                    .child(copy_button(
                        "copy-hook",
                        "copy",
                        tt("Copy"),
                        theme,
                        move || url.clone(),
                    ))
                    .child(
                        button("rotate-hook", Action::Rotate.label(), theme)
                            .disabled(self.busy())
                            .on_click(cx.listener(move |this, _, window, cx| {
                                this.act(Action::Rotate, &id, window, cx)
                            })),
                    ),
            );
        }
        if expanded {
            item = item.child(self.runs(&s.id, theme, cx));
        }
        div().child(item)
    }

    fn runs(&self, id: &str, theme: Theme, cx: &Context<Self>) -> Div {
        if let Some(error) = self.history.error() {
            let id = id.to_owned();
            return pane::retry(
                error.to_owned(),
                theme,
                cx.listener(move |this, _, _, cx| this.load_history(id.clone(), cx)),
            );
        }
        let Some(data) = self.history.data() else {
            return pane::loading(theme).flex_none();
        };
        if data.runs.is_empty() {
            return pane::empty("", tt("It hasn't run yet."), "", theme).flex_none();
        }
        column()
            .gap(px(6.))
            .text_size(px(11.5))
            .children(data.runs.iter().map(|run| {
                let session_id = run.session_id.clone();
                column()
                    .gap(px(2.))
                    .border_t_1()
                    .border_color(theme.line)
                    .py(px(6.))
                    .child(
                        row()
                            .flex_wrap()
                            .gap(px(8.))
                            .text_color(theme.muted)
                            .child(status(run, theme))
                            .child(source(run))
                            .when(!session_id.is_empty(), |view| {
                                view.child(
                                    button(
                                        SharedString::from(format!("run-{}", run.id)),
                                        tt("Open session"),
                                        theme,
                                    )
                                    .on_click(cx.listener(
                                        move |this, _, _, cx| {
                                            this.ctx.open_session(&session_id, cx)
                                        },
                                    )),
                                )
                            }),
                    )
                    .when(!run.summary.is_empty(), |view| {
                        view.child(run.summary.clone())
                    })
                    .when(!run.error.is_empty(), |view| {
                        view.child(div().text_color(theme.bad).child(run.error.clone()))
                    })
            }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn active_rows_sort_by_instant_before_undated_and_finished_rows() {
        let tasks = [
            ("done", true, "2025-01-01T01:00:00Z"),
            ("waiting", false, ""),
            ("later", false, "2025-02-01T09:00:00Z"),
            ("first", false, "2025-02-01T10:00:00+02:00"),
        ]
        .map(|(id, done, next)| Schedule {
            id: id.into(),
            done,
            next_run_at: next.into(),
            ..Default::default()
        });
        assert_eq!(
            ordered(&tasks)
                .iter()
                .map(|s| s.id.as_str())
                .collect::<Vec<_>>(),
            ["first", "later", "waiting", "done"]
        );
        assert_eq!(tasks[0].id, "done");
    }

    #[test]
    fn trust_takes_priority_and_remote_runs_require_a_connected_server() {
        let mut s = Schedule {
            needs_trust: true,
            paused: true,
            prompt: " Long\n  prompt ".into(),
            ..Default::default()
        };
        assert_eq!(name(&s), "Long prompt");
        assert_eq!(state(&s), "Waiting for your approval");
        assert!(!Action::Run.available(&s, true));
        s.needs_trust = false;
        assert!(!Action::Run.available(&s, false));
        assert!(Action::Run.available(&s, true));
        assert!(Action::Resume.available(&s, true));
        assert!(!Action::Rotate.available(&s, true));
    }
}
