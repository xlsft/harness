use super::{PaneContext, Scheduled};
use crate::panes::Pane;
use gpui::{Context, Subscription, Window};
use harness_session::Catalog;
use harness_wire::harness::agent::v1::{ListScheduleRunsRequest, ListSchedulesRequest, Schedule};

/// A run can either continue its originating session or open one of its own.
fn changed(previous: &Catalog, current: &Catalog, tasks: &[Schedule]) -> bool {
    if std::ptr::eq(previous.sessions(), current.sessions()) {
        return false;
    }
    if previous.len() != current.len() {
        return true;
    }
    let transitioned = |id: &str| {
        !id.is_empty() && previous.get(id).map(|s| s.status) != current.get(id).map(|s| s.status)
    };
    tasks.iter().any(|task| {
        transitioned(&task.session_id)
            || task
                .last_run
                .as_ref()
                .is_some_and(|run| transitioned(&run.session_id))
    })
}

impl Scheduled {
    // The agent exposes run history as a snapshot. Invalidate it on session events
    // and re-entry without keeping a separate connection or polling in the view.
    pub(super) fn observe(
        ctx: &PaneContext,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Vec<Subscription> {
        let Some(shell) = ctx.shell.upgrade() else {
            return Vec::new();
        };
        let mut visible = true;
        let mut catalog: Option<Catalog> = None;
        vec![
            cx.observe(&shell, move |this, shell, cx| {
                let shell = shell.read(cx);
                let active = shell.panes.active() == Some(Pane::Scheduled);
                let entering = !std::mem::replace(&mut visible, active) && active;
                let next = &shell.sessions;
                let affected = catalog.as_ref().is_some_and(|old| {
                    changed(
                        old,
                        next,
                        this.tasks
                            .data()
                            .map_or(&[], |data| data.schedules.as_slice()),
                    )
                });
                catalog = Some(next.clone());
                if active && (entering || affected) {
                    this.invalidate(cx);
                }
            }),
            cx.observe_window_activation(window, |this, window, cx| {
                if window.is_window_active()
                    && this
                        .ctx
                        .shell
                        .upgrade()
                        .is_some_and(|shell| shell.read(cx).panes.active() == Some(Pane::Scheduled))
                {
                    this.invalidate(cx);
                }
            }),
        ]
    }

    fn invalidate(&mut self, cx: &mut Context<Self>) {
        if self.busy() || self.editor.is_some() || self.confirmation.is_some() {
            self.dirty = true;
            return;
        }
        self.refresh(cx);
    }

    pub(super) fn refresh(&mut self, cx: &mut Context<Self>) {
        if self.busy() {
            return;
        }
        self.dirty = false;
        let service = self.ctx.service.clone();
        self.tasks.refresh_then(
            cx,
            |this| &mut this.tasks,
            async move { service.list_schedules(ListSchedulesRequest {}).await },
            |this, cx| {
                if this.dirty {
                    this.refresh(cx);
                    return;
                }
                let Some(id) = this.expanded.clone() else {
                    return;
                };
                if this
                    .tasks
                    .data()
                    .is_some_and(|data| data.schedules.iter().any(|s| s.id == id))
                {
                    this.load_history(id, cx);
                } else {
                    this.expanded = None;
                    this.history.clear();
                }
            },
        );
    }

    pub(super) fn load_history(&mut self, id: String, cx: &mut Context<Self>) {
        if self.expanded.as_deref() != Some(id.as_str()) {
            return;
        }
        let service = self.ctx.service.clone();
        self.history
            .refresh(cx, |this| &mut this.history, async move {
                service
                    .list_schedule_runs(ListScheduleRunsRequest { id, limit: 0 })
                    .await
            });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_wire::harness::agent::v1::{ScheduleRun, SessionInfo, SessionStatus};

    #[test]
    fn only_new_sessions_and_linked_status_transitions_invalidate_runs() {
        let session = |id: &str| SessionInfo {
            id: id.into(),
            status: SessionStatus::Idle as i32,
            ..Default::default()
        };
        let initial = Catalog::new(["owner", "run", "other"].map(session).into());
        let tasks = [Schedule {
            session_id: "owner".into(),
            last_run: Some(ScheduleRun {
                session_id: "run".into(),
                ..Default::default()
            }),
            ..Default::default()
        }];
        let mut next = initial.clone();
        assert!(!changed(&initial, &next, &tasks));
        next.upsert(&SessionInfo {
            title: "Renamed".into(),
            ..session("run")
        });
        assert!(!changed(&initial, &next, &tasks));
        for (id, affected) in [
            ("other", false),
            ("owner", true),
            ("run", true),
            ("new", true),
        ] {
            let mut next = initial.clone();
            next.upsert(&SessionInfo {
                status: SessionStatus::Working as i32,
                ..session(id)
            });
            assert_eq!(changed(&initial, &next, &tasks), affected, "{id}");
        }
    }
}
