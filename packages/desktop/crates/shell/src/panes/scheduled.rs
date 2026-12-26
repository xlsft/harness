//! Scheduled tasks and their run history for the active connection.

mod editor;
mod list;
mod timing;

use super::{PaneContext, resource::Resource};
use editor::Editor;
use gpui::{AnyView, App, Context, Div, Window, div, prelude::*, px};
use harness_input::Confirmation;
use harness_locales::tt;
use harness_ui::{Theme, button, column, pane, row, spinner};
use harness_wire::harness::agent::v1::{
    CreateScheduleRequest, DeleteScheduleRequest, ListScheduleRunsRequest,
    ListScheduleRunsResponse, ListSchedulesRequest, ListSchedulesResponse,
    RotateScheduleWebhookRequest, RunScheduleNowRequest, Schedule, ScheduleTriggerKind,
    SetSchedulePausedRequest, TrustScheduleRequest, UpdateScheduleRequest,
    UpdateUserPreferencesRequest,
};

pub(super) fn open(ctx: PaneContext, _: &mut Window, cx: &mut App) -> AnyView {
    cx.new(|cx| {
        let mut scheduled = Scheduled {
            ctx,
            tasks: Resource::default(),
            history: Resource::default(),
            change: Resource::default(),
            expanded: None,
            templates: false,
            editor: None,
            confirmation: None,
        };
        scheduled.refresh(cx);
        scheduled
    })
    .into()
}

struct Scheduled {
    ctx: PaneContext,
    tasks: Resource<ListSchedulesResponse>,
    history: Resource<ListScheduleRunsResponse>,
    change: Resource<Option<&'static str>>,
    expanded: Option<String>,
    templates: bool,
    editor: Option<Editor>,
    confirmation: Option<Pending>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Action {
    Run,
    Trust,
    Pause,
    Resume,
    Delete,
    Rotate,
}

impl Action {
    fn label(self) -> &'static str {
        match self {
            Self::Run => tt("Run now"),
            Self::Trust => tt("Allow on this machine"),
            Self::Pause => tt("Pause"),
            Self::Resume => tt("Resume"),
            Self::Delete => tt("Delete"),
            Self::Rotate => tt("New address"),
        }
    }

    fn available(self, schedule: &Schedule, synced: bool) -> bool {
        match self {
            Self::Run => synced && schedule.problem.is_empty() && !schedule.needs_trust,
            Self::Trust => schedule.needs_trust,
            Self::Pause => !schedule.done && !schedule.paused,
            Self::Resume => !schedule.done && schedule.paused,
            Self::Delete => true,
            Self::Rotate => schedule.trigger.as_ref().is_some_and(|t| {
                t.kind() == ScheduleTriggerKind::Webhook && !t.webhook_url.is_empty()
            }),
        }
    }

    fn warning(self) -> Option<&'static str> {
        match self {
            Self::Run => Some(tt("Run this scheduled task now?")),
            Self::Trust => Some(tt("Allow this task to run automatically on this machine?")),
            Self::Delete => Some(tt("This deletes the schedule and stops future runs.")),
            Self::Rotate => Some(tt(
                "The old webhook address will stop working immediately. Update every caller to use the new address.",
            )),
            Self::Pause | Self::Resume => None,
        }
    }
}

struct Pending {
    action: Action,
    id: String,
    typed: Option<Confirmation>,
}

impl Pending {
    fn valid(&self, cx: &App) -> bool {
        self.typed
            .as_ref()
            .is_none_or(|confirmation| confirmation.valid(cx))
    }
}

impl Scheduled {
    fn busy(&self) -> bool {
        self.change.loading() || self.tasks.loading()
    }

    fn refresh(&mut self, cx: &mut Context<Self>) {
        if self.busy() {
            return;
        }
        let service = self.ctx.service.clone();
        self.tasks.refresh(cx, |this| &mut this.tasks, async move {
            service.list_schedules(ListSchedulesRequest {}).await
        });
        if let Some(id) = self.expanded.clone() {
            self.load_history(id, cx);
        }
    }

    fn load_history(&mut self, id: String, cx: &mut Context<Self>) {
        let service = self.ctx.service.clone();
        self.history
            .refresh(cx, |this| &mut this.history, async move {
                service
                    .list_schedule_runs(ListScheduleRunsRequest { id, limit: 0 })
                    .await
            });
    }

    fn toggle_history(&mut self, id: &str, cx: &mut Context<Self>) {
        self.history.clear();
        if self.expanded.as_deref() == Some(id) {
            self.expanded = None;
            cx.notify();
            return;
        }
        self.expanded = Some(id.to_owned());
        self.load_history(id.to_owned(), cx);
    }

    fn write(
        &mut self,
        cx: &mut Context<Self>,
        request: impl Future<Output = Result<Option<&'static str>, String>> + 'static,
    ) {
        if self.busy() {
            return;
        }
        self.change.load_then(
            cx,
            |this| &mut this.change,
            request,
            |this, cx| {
                if this.confirmation.as_ref().is_some_and(|action| {
                    action.action == Action::Delete && this.expanded.as_ref() == Some(&action.id)
                }) {
                    this.expanded = None;
                    this.history.clear();
                }
                if this.editor.take().is_some() {
                    this.templates = false;
                }
                this.confirmation = None;
                this.refresh(cx);
            },
        );
    }

    fn save(&mut self, cx: &mut Context<Self>) {
        let Some(schedule) = self.editor.as_ref().and_then(|editor| editor.build(cx)) else {
            return;
        };
        let service = self.ctx.service.clone();
        self.write(cx, async move {
            if schedule.id.is_empty() {
                service
                    .create_schedule(CreateScheduleRequest {
                        schedule: Some(schedule),
                    })
                    .await?;
            } else {
                service
                    .update_schedule(UpdateScheduleRequest {
                        schedule: Some(schedule),
                    })
                    .await?;
            }
            Ok(None)
        });
    }

    fn enable(&mut self, cx: &mut Context<Self>) {
        if self.tasks.data().is_none_or(|data| data.enabled) {
            return;
        }
        let service = self.ctx.service.clone();
        self.write(cx, async move {
            service
                .preferences(Some(UpdateUserPreferencesRequest {
                    schedules_enabled: Some(true),
                    ..Default::default()
                }))
                .await?;
            Ok(None)
        });
    }

    fn act(&mut self, action: Action, id: &str, window: &mut Window, cx: &mut Context<Self>) {
        if self.busy() || self.editor.is_some() || self.confirmation.is_some() {
            return;
        }
        let Some(data) = self.tasks.data() else {
            return;
        };
        let Some(task) = data
            .schedules
            .iter()
            .find(|s| s.id == id && action.available(s, data.synced))
        else {
            return;
        };
        if action.warning().is_some() {
            self.change.clear();
            let typed = matches!(action, Action::Delete | Action::Rotate)
                .then(|| Confirmation::new(list::name(task), window, cx));
            self.confirmation = Some(Pending {
                action,
                id: id.into(),
                typed,
            });
            cx.notify();
            return;
        }
        self.apply(action, id.to_owned(), cx);
    }

    fn apply(&mut self, action: Action, id: String, cx: &mut Context<Self>) {
        if action.warning().is_some()
            && !self.confirmation.as_ref().is_some_and(|pending| {
                pending.action == action && pending.id == id && pending.valid(cx)
            })
        {
            return;
        }
        let service = self.ctx.service.clone();
        self.write(cx, async move {
            match action {
                Action::Run => {
                    let result = service
                        .run_schedule_now(RunScheduleNowRequest { id })
                        .await?;
                    if result.queued_on_other_device {
                        return Ok(Some(tt("Queued on the server.")));
                    }
                }
                Action::Pause | Action::Resume => {
                    service
                        .set_schedule_paused(SetSchedulePausedRequest {
                            id,
                            paused: action == Action::Pause,
                        })
                        .await?;
                }
                Action::Trust => {
                    service.trust_schedule(TrustScheduleRequest { id }).await?;
                }
                Action::Delete => {
                    service
                        .delete_schedule(DeleteScheduleRequest { id })
                        .await?;
                }
                Action::Rotate => {
                    service
                        .rotate_schedule_webhook(RotateScheduleWebhookRequest { id })
                        .await?;
                }
            }
            Ok(None)
        });
    }

    fn cancel(&self, theme: Theme, cx: &Context<Self>) -> impl IntoElement {
        button("cancel-schedule", tt("Cancel"), theme)
            .disabled(self.busy())
            .on_click(cx.listener(|this, _, _, cx| {
                if this.busy() {
                    return;
                }
                this.confirmation = None;
                this.editor = None;
                this.change.clear();
                cx.notify();
            }))
    }

    fn confirm(&self, confirm: &Pending, theme: Theme, cx: &Context<Self>) -> Div {
        let id = confirm.id.clone();
        let action = confirm.action;
        let mut content = column().gap(px(12.)).p(px(12.)).child(
            div()
                .text_color(theme.warn)
                .child(action.warning().unwrap_or_default()),
        );
        if let Some(task) = self
            .tasks
            .data()
            .and_then(|data| data.schedules.iter().find(|s| s.id == id))
        {
            content = content.child(list::name(task)).child(task.prompt.clone());
        }
        if let Some(typed) = &confirm.typed {
            content = content.child(typed.field(theme));
        }
        content.child(
            row().gap(px(8.)).child(self.cancel(theme, cx)).child(
                button("confirm-schedule", action.label(), theme)
                    .color(if confirm.typed.is_some() {
                        theme.bad
                    } else {
                        theme.strong
                    })
                    .disabled(self.busy() || !confirm.valid(cx))
                    .on_click(
                        cx.listener(move |this, _, _, cx| this.apply(action, id.clone(), cx)),
                    ),
            ),
        )
    }
}

impl Render for Scheduled {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::from_appearance(window.appearance());
        let mut frame = pane::frame(theme);
        if self.busy() && self.tasks.data().is_some() && self.editor.is_none() {
            frame = frame.child(spinner("schedule-busy", 14., theme.accent));
        }
        if let Some(error) = self.change.error() {
            frame = frame.child(div().text_color(theme.bad).child(error.to_owned()));
        }
        if let Some(Some(message)) = self.change.data() {
            frame = frame.child(div().text_color(theme.accent).child(*message));
        }
        if let Some(confirm) = &self.confirmation {
            return frame.child(
                pane::body("confirm-change", theme).child(self.confirm(confirm, theme, cx)),
            );
        }
        if let Some(editor) = &self.editor {
            return frame.child(self.form(editor, theme, cx));
        }
        if let Some(error) = self.tasks.error() {
            frame = frame.child(pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.refresh(cx)),
            ));
        }
        let Some(data) = self.tasks.data() else {
            return frame.when(self.tasks.loading(), |frame| {
                frame.child(pane::loading(theme))
            });
        };
        self.list(frame, data, theme, cx)
    }
}
