use super::{
    Scheduled,
    timing::{self, Frequency},
};
use chrono::{DateTime, Local};
use gpui::{App, Context, Div, Entity, Subscription, Window, div, prelude::*, px};
use harness_input::{Changed, Placeholder, TextInput};
use harness_locales::tt;
use harness_ui::{Theme, button, menu_item, pane};
use harness_wire::harness::agent::v1::{Schedule, ScheduleTrigger, ScheduleTriggerKind};

const TRIAGE_PROMPT: &str = "Look at the issues created or reopened since the last run in the connected trackers.

For each: say whether it is a bug, a feature request or a question, how urgent it looks, which part of the code it touches, and who changed that code most recently. Point out duplicates of existing issues. Give the result as a table. Do not edit or comment on the issues.";

pub(super) struct Editor {
    base: Schedule,
    name: Entity<TextInput>,
    prompt: Entity<TextInput>,
    at: Entity<TextInput>,
    minutes: Entity<TextInput>,
    cron: Entity<TextInput>,
    time: Entity<TextInput>,
    minute: Entity<TextInput>,
    kind: ScheduleTriggerKind,
    frequency: Frequency,
    day: u8,
    advanced: bool,
    _subscriptions: Vec<Subscription>,
}

fn trigger_label(kind: ScheduleTriggerKind) -> &'static str {
    match kind {
        ScheduleTriggerKind::Once => tt("scheduled.trigger.once"),
        ScheduleTriggerKind::Interval => tt("scheduled.trigger.interval"),
        ScheduleTriggerKind::Webhook => tt("scheduled.trigger.webhook"),
        ScheduleTriggerKind::Cron => tt("scheduled.trigger.cron"),
        _ => tt("scheduled.trigger.placeholder"),
    }
}

impl Editor {
    fn new(base: Schedule, window: &mut Window, cx: &mut Context<Scheduled>) -> Self {
        let mut subscriptions = Vec::new();
        let mut input = |placeholder: Placeholder, value: &str, multiline: bool| {
            let field = cx.new(|cx| {
                let mut input = if multiline {
                    TextInput::new(placeholder, window, cx)
                } else {
                    TextInput::single_line(placeholder, window, cx)
                };
                input.set_value(value, window, cx);
                input
            });
            subscriptions.push(cx.subscribe(&field, |_, _, _: &Changed, cx| cx.notify()));
            field
        };
        let trigger = base.trigger.as_ref().cloned().unwrap_or_default();
        let cron = if trigger.cron.is_empty() {
            timing::WEEKDAYS
        } else {
            &trigger.cron
        };
        let (frequency, time, day) =
            Frequency::parse(cron).unwrap_or((Frequency::Custom, "09:00".into(), 1));
        let at = DateTime::parse_from_rfc3339(&trigger.at)
            .map(|date| {
                date.with_timezone(&Local)
                    .format(timing::LOCAL_TIME)
                    .to_string()
            })
            .unwrap_or_default();
        let minutes = if trigger.every_seconds == 0 {
            "60".to_owned()
        } else {
            (trigger.every_seconds as f64 / 60.).to_string()
        };
        Self {
            name: input(
                Placeholder::Localized(|| tt("common.field.optional")),
                &base.name,
                false,
            ),
            prompt: input(
                Placeholder::Localized(|| tt("scheduled.editor.instructionsHint")),
                &base.prompt,
                true,
            ),
            at: input("YYYY-MM-DD HH:MM".into(), &at, false),
            minutes: input("60".into(), &minutes, false),
            cron: input(timing::WEEKDAYS.into(), cron, false),
            time: input("HH:MM".into(), &time, false),
            minute: input("00".into(), &time[3..], false),
            kind: trigger.kind(),
            frequency,
            day,
            base,
            advanced: false,
            _subscriptions: subscriptions,
        }
    }

    fn trigger(&self, cx: &App) -> Option<ScheduleTrigger> {
        let mut trigger = ScheduleTrigger {
            kind: self.kind as i32,
            cooldown_seconds: self.base.trigger.as_ref().map_or(0, |t| t.cooldown_seconds),
            ..Default::default()
        };
        match self.kind {
            ScheduleTriggerKind::Once => trigger.at = timing::once(self.at.read(cx).value())?,
            ScheduleTriggerKind::Interval => {
                trigger.every_seconds = timing::seconds(self.minutes.read(cx).value())?
            }
            ScheduleTriggerKind::Cron => {
                trigger.cron = self.frequency.cron(
                    self.time.read(cx).value(),
                    self.minute.read(cx).value(),
                    self.day,
                    self.cron.read(cx).value(),
                )?;
                if let Some(base) = &self.base.trigger {
                    trigger.timezone.clone_from(&base.timezone);
                }
            }
            ScheduleTriggerKind::Webhook => {}
            _ => return None,
        }
        Some(trigger)
    }

    pub(super) fn build(&self, cx: &App) -> Option<Schedule> {
        let prompt = self.prompt.read(cx).value();
        if prompt.trim().is_empty() {
            return None;
        }
        Some(Schedule {
            id: self.base.id.clone(),
            name: self.name.read(cx).value().trim().to_owned(),
            prompt: prompt.to_owned(),
            trigger: Some(self.trigger(cx)?),
            permission_mode: "dontAsk".into(),
            model: self.base.model.clone(),
            engine: self.base.engine.clone(),
            effort: self.base.effort.clone(),
            catch_up: self.base.catch_up,
            paused: self.base.paused,
            max_runs: self.base.max_runs,
            expires_at: self.base.expires_at.clone(),
            device_id: self.base.device_id.clone(),
            ..Default::default()
        })
    }
}

impl Scheduled {
    pub(super) fn edit(
        &mut self,
        id: Option<&str>,
        template: bool,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if self.busy() {
            return;
        }
        let Some(data) = self.tasks.data() else {
            return;
        };
        let schedule = match id {
            Some(id) => {
                let Some(schedule) = data
                    .schedules
                    .iter()
                    .find(|s| s.id == id && s.session_id.is_empty())
                else {
                    return;
                };
                schedule.clone()
            }
            None if data.synced => Schedule {
                name: if template {
                    tt("scheduled.template.issueTriage").into()
                } else {
                    String::new()
                },
                prompt: if template {
                    TRIAGE_PROMPT.into()
                } else {
                    String::new()
                },
                catch_up: true,
                trigger: Some(ScheduleTrigger {
                    kind: ScheduleTriggerKind::Cron as i32,
                    cron: if template {
                        timing::TRIAGE
                    } else {
                        timing::WEEKDAYS
                    }
                    .into(),
                    ..Default::default()
                }),
                ..Default::default()
            },
            None => return,
        };
        self.change.clear();
        self.editor = Some(Editor::new(schedule, window, cx));
        cx.notify();
    }

    pub(super) fn form(&self, editor: &Editor, theme: Theme, cx: &Context<Self>) -> Div {
        let new = editor.base.id.is_empty();
        let title = if new {
            tt("scheduled.editor.createTitle")
        } else {
            tt("scheduled.editor.editTitle")
        };
        let frame = pane::frame(theme).child(pane::toolbar(theme).child(title));
        if self.busy() {
            return frame.child(pane::loading(theme));
        }
        let mut body = pane::body("schedule-editor", theme)
            .gap(px(16.))
            .child(pane::field(
                tt("common.field.name"),
                editor.name.clone(),
                theme,
            ))
            .child(pane::field(
                tt("scheduled.editor.instructions"),
                editor.prompt.clone(),
                theme,
            ))
            .child(pane::field(
                tt("scheduled.editor.trigger"),
                choice(
                    "trigger",
                    editor.kind,
                    [
                        ScheduleTriggerKind::Once,
                        ScheduleTriggerKind::Interval,
                        ScheduleTriggerKind::Cron,
                        ScheduleTriggerKind::Webhook,
                    ],
                    trigger_label,
                    |editor, kind| editor.kind = kind,
                    theme,
                    cx,
                ),
                theme,
            ));
        match editor.kind {
            ScheduleTriggerKind::Cron => {
                body = body.child(pane::field(
                    tt("scheduled.editor.frequency"),
                    choice(
                        "frequency",
                        editor.frequency,
                        [
                            Frequency::Hourly,
                            Frequency::Daily,
                            Frequency::Weekdays,
                            Frequency::Weekly,
                            Frequency::Custom,
                        ],
                        Frequency::label,
                        |editor, frequency| editor.frequency = frequency,
                        theme,
                        cx,
                    ),
                    theme,
                ));
                if editor.frequency == Frequency::Weekly {
                    body = body.child(pane::field(
                        tt("scheduled.editor.day"),
                        choice(
                            "day",
                            editor.day,
                            0..7,
                            timing::day_name,
                            |editor, day| editor.day = day,
                            theme,
                            cx,
                        ),
                        theme,
                    ));
                }
                let (label, field) = match editor.frequency {
                    Frequency::Hourly => (tt("scheduled.editor.minute"), &editor.minute),
                    Frequency::Custom => (tt("scheduled.editor.cronHint"), &editor.cron),
                    _ => (tt("scheduled.editor.time"), &editor.time),
                };
                body = body.child(pane::field(label, field.clone(), theme));
            }
            ScheduleTriggerKind::Once => {
                body = body.child(pane::field(
                    tt("scheduled.editor.onceAt"),
                    editor.at.clone(),
                    theme,
                ))
            }
            ScheduleTriggerKind::Interval => {
                body = body.child(pane::field(
                    tt("scheduled.editor.intervalMinutes"),
                    editor.minutes.clone(),
                    theme,
                ))
            }
            ScheduleTriggerKind::Webhook => body = body.child(tt("scheduled.editor.webhookHint")),
            _ => body = body.child(tt("scheduled.editor.replaceFileTrigger")),
        }
        if !editor.base.cwd.is_empty() || editor.base.worktree {
            body = body.child(
                div()
                    .text_color(theme.warn)
                    .child(tt("scheduled.editor.serverMigrationWarning")),
            );
        }
        let invalid_trigger = editor.trigger(cx).is_none();
        if invalid_trigger {
            body = body.child(
                div()
                    .text_color(theme.warn)
                    .child(tt("scheduled.editor.invalidTrigger")),
            );
        }
        body = body.child(
            button("advanced", tt("scheduled.editor.advanced"), theme)
                .selected(editor.advanced)
                .on_click(cx.listener(|this, _, _, cx| {
                    if let Some(editor) = &mut this.editor {
                        editor.advanced = !editor.advanced;
                        cx.notify();
                    }
                })),
        );
        if editor.advanced {
            let label = tt("scheduled.editor.catchUp");
            body = body.child(pane::setting(
                label,
                pane::switch("catch-up", label, editor.base.catch_up, theme).on_click(cx.listener(
                    |this, _, _, cx| {
                        if let Some(editor) = &mut this.editor {
                            editor.base.catch_up = !editor.base.catch_up;
                            cx.notify();
                        }
                    },
                )),
                theme,
            ));
        }
        frame.child(body).child(
            pane::toolbar(theme)
                .justify_end()
                .child(self.cancel(theme, cx))
                .child(
                    button(
                        "save-schedule",
                        if new {
                            tt("common.action.create")
                        } else {
                            tt("common.action.save")
                        },
                        theme,
                    )
                    .primary()
                    .disabled(editor.prompt.read(cx).value().trim().is_empty() || invalid_trigger)
                    .on_click(cx.listener(|this, _, _, cx| this.save(cx))),
                ),
        )
    }
}

fn choice<T: Copy + Eq + 'static>(
    id: &'static str,
    selected: T,
    options: impl IntoIterator<Item = T>,
    label: fn(T) -> &'static str,
    apply: fn(&mut Editor, T),
    theme: Theme,
    cx: &Context<Scheduled>,
) -> impl IntoElement {
    pane::select_menu(id, label(selected), theme).items(options.into_iter().map(|option| {
        menu_item(label(option))
            .selected(selected == option)
            .on_click(cx.listener(move |this, _, _, cx| {
                if let Some(editor) = &mut this.editor {
                    apply(editor, option);
                    cx.notify();
                }
            }))
    }))
}
