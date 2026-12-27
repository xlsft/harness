use super::{
    Scheduled,
    timing::{self, Frequency},
};
use chrono::{DateTime, Local};
use gpui::{App, Context, Entity, Focusable, Subscription, Window, div, prelude::*, px};
use harness_input::{Changed, Placeholder, TextInput};
use harness_locales::tt;
use harness_ui::{Menu, Modal, Theme, button, column, menu_item, modal, pane, row};
use harness_wire::harness::agent::v1::{Schedule, ScheduleTrigger, ScheduleTriggerKind};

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
        if self.busy() || self.editor.is_some() || self.confirmation.is_some() {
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
                    tt("scheduled.templates.issueTriage.prompt").into()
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

    pub(super) fn form(&self, editor: &Editor, cx: &Context<Self>) -> Modal {
        let theme = Theme::current();

        let new = editor.base.id.is_empty();
        let title = if new {
            tt("scheduled.editor.createTitle")
        } else {
            tt("scheduled.editor.editTitle")
        };
        let pending = self.busy();
        let input = |field: &Entity<TextInput>| {
            if pending {
                field.read(cx).disabled_view(cx).into_any_element()
            } else {
                field.clone().into_any_element()
            }
        };
        let mut body = column()
            .flex_none()
            .text_size(px(12.5))
            .gap(px(16.))
            .child(pane::field(tt("common.field.name"), input(&editor.name)))
            .child(pane::field(
                tt("scheduled.editor.instructions"),
                input(&editor.prompt),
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
                    cx,
                )
                .disabled(pending),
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
                        cx,
                    )
                    .disabled(pending),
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
                            cx,
                        )
                        .disabled(pending),
                    ));
                }
                let (label, field) = match editor.frequency {
                    Frequency::Hourly => (tt("scheduled.editor.minute"), &editor.minute),
                    Frequency::Custom => (tt("scheduled.editor.cronHint"), &editor.cron),
                    _ => (tt("scheduled.editor.time"), &editor.time),
                };
                body = body.child(pane::field(label, input(field)));
            }
            ScheduleTriggerKind::Once => {
                body = body.child(pane::field(
                    tt("scheduled.editor.onceAt"),
                    input(&editor.at),
                ))
            }
            ScheduleTriggerKind::Interval => {
                body = body.child(pane::field(
                    tt("scheduled.editor.intervalMinutes"),
                    input(&editor.minutes),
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
            button("advanced", tt("scheduled.editor.advanced"))
                .selected(editor.advanced)
                .disabled(pending)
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
                pane::switch("catch-up", label, editor.base.catch_up)
                    .disabled(pending)
                    .on_click(cx.listener(|this, _, _, cx| {
                        if let Some(editor) = &mut this.editor {
                            editor.base.catch_up = !editor.base.catch_up;
                            cx.notify();
                        }
                    })),
            ));
        }
        modal("schedule-editor", title)
            .width(560.)
            .initial_focus(editor.name.read(cx).focus_handle(cx))
            .when(!pending, |dialog| {
                dialog.on_dismiss(cx.listener(|this, _, _, cx| this.dismiss(cx)))
            })
            .child(body)
            .footer(
                column()
                    .w_full()
                    .gap(px(12.))
                    .when_some(self.change.error(), |footer, error| {
                        footer.child(
                            div()
                                .debug_selector(|| "schedule-save-error".into())
                                .text_color(theme.bad)
                                .child(error.to_owned()),
                        )
                    })
                    .child(
                        row()
                            .justify_end()
                            .gap(px(8.))
                            .child(self.cancel(cx).hit_size(36.).size(14.))
                            .child(
                                button(
                                    "save-schedule",
                                    if new {
                                        tt("common.action.create")
                                    } else {
                                        tt("common.action.save")
                                    },
                                )
                                .primary()
                                .hit_size(36.)
                                .size(14.)
                                .disabled(
                                    pending
                                        || editor.prompt.read(cx).value().trim().is_empty()
                                        || invalid_trigger,
                                )
                                .on_click(cx.listener(|this, _, _, cx| this.save(cx))),
                            ),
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
    cx: &Context<Scheduled>,
) -> Menu {
    pane::select_menu(id, label(selected)).items(options.into_iter().map(|option| {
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
