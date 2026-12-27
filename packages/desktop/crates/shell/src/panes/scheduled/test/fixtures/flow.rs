use super::{PaneContext, Scheduled};
use gpui::{Entity, TestAppContext, VisualTestContext, WeakEntity};
use harness_actions::{Command, Query, Service};
use harness_wire::harness::agent::v1::{ListSchedulesResponse, Schedule};

fn fixture(
    cx: &mut TestAppContext,
) -> (
    Entity<Scheduled>,
    async_channel::Receiver<Command>,
    &mut VisualTestContext,
) {
    cx.update(harness_input::init);
    let (commands, requests) = async_channel::bounded(8);
    let ctx = PaneContext {
        service: Service::new(commands),
        session_id: String::new(),
        session: None,
        section: None,
        shell: WeakEntity::new_invalid(),
    };
    let (pane, cx) = cx.add_window_view(|window, cx| Scheduled::new(ctx, window, cx));
    cx.run_until_parked();
    let Command::Query(Query::ListSchedules(list)) = requests.try_recv().unwrap() else {
        panic!("expected initial schedule list")
    };
    list.reply
        .try_send(Ok(ListSchedulesResponse {
            enabled: true,
            synced: true,
            schedules: vec![Schedule {
                id: "old".into(),
                name: "Cleanup".into(),
                ..Default::default()
            }],
            ..Default::default()
        }))
        .unwrap();
    cx.run_until_parked();
    (pane, requests, cx)
}

#[gpui::test]
fn removing_a_task_invalidates_its_inflight_history(cx: &mut TestAppContext) {
    let (pane, requests, cx) = fixture(cx);
    pane.update(cx, |this, cx| this.toggle_history("old", cx));
    cx.run_until_parked();
    let Command::Query(Query::ListScheduleRuns(history)) = requests.try_recv().unwrap() else {
        panic!("expected history request")
    };
    assert_eq!(history.request.id, "old");
    pane.update(cx, |this, cx| this.refresh(cx));
    cx.run_until_parked();
    let Command::Query(Query::ListSchedules(list)) = requests.try_recv().unwrap() else {
        panic!("expected list refresh")
    };
    list.reply
        .try_send(Ok(ListSchedulesResponse::default()))
        .unwrap();
    cx.run_until_parked();
    assert!(history.reply.is_closed());
    assert!(requests.is_empty());
    pane.read_with(cx, |this, _| assert!(this.expanded.is_none()));
}

#[gpui::test]
fn schedule_trigger_and_frequency_menus_close_before_the_dialog(cx: &mut TestAppContext) {
    use gpui::{px, size};

    let (pane, requests, cx) = fixture(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    cx.update(|window, cx| pane.update(cx, |this, cx| this.edit(None, false, window, cx)));
    cx.run_until_parked();
    let mut prior = None;
    for selector in ["menu-trigger-trigger", "menu-trigger-frequency"] {
        let trigger = cx.debug_bounds(selector).unwrap();
        cx.simulate_click(trigger.center(), Default::default());
        cx.run_until_parked();
        // GPUI retains debug bounds after dismissal. Each trigger must move the popup.
        let panel = cx.debug_bounds("menu-panel").unwrap();
        assert_ne!(prior.replace(panel), Some(panel), "{selector}");
        cx.simulate_keystrokes("escape");
        cx.run_until_parked();
        pane.read_with(cx, |this, _| assert!(this.editor.is_some()));
    }
    cx.simulate_keystrokes("escape");
    cx.run_until_parked();
    pane.read_with(cx, |this, _| assert!(this.editor.is_none()));
    assert!(requests.is_empty());
}

#[gpui::test]
fn schedule_dialog_preserves_the_list_and_rejects_dismissal_during_save(cx: &mut TestAppContext) {
    use gpui::{point, px, size};

    let (pane, requests, cx) = fixture(cx);
    for id in [None, Some("old")] {
        cx.update(|window, cx| pane.update(cx, |this, cx| this.edit(id, false, window, cx)));
        cx.simulate_resize(size(px(if id.is_some() { 1000. } else { 1440. }), px(900.)));
        cx.run_until_parked();
        let dialog = cx.debug_bounds("modal-dialog").unwrap();
        let toolbar = cx.debug_bounds("schedule-toolbar").unwrap();
        assert_eq!(dialog.size.width, px(560.));
        assert_eq!(dialog.center().x, toolbar.center().x);
        assert_eq!(dialog.center().y, px(450.));
        cx.simulate_keystrokes("escape");
        cx.run_until_parked();
        pane.read_with(cx, |this, _| assert!(this.editor.is_none()));
        assert!(requests.is_empty());
    }

    cx.update(|window, cx| pane.update(cx, |this, cx| this.edit(None, true, window, cx)));
    cx.run_until_parked();
    pane.update(cx, |this, cx| this.save(cx));
    cx.run_until_parked();
    let Command::Query(Query::CreateSchedule(call)) = requests.try_recv().unwrap() else {
        panic!("expected template creation")
    };
    let backdrop = point(px(8.), px(8.));
    cx.simulate_click(backdrop, Default::default());
    cx.simulate_keystrokes("escape");
    cx.run_until_parked();
    pane.read_with(cx, |this, _| assert!(this.busy() && this.editor.is_some()));
    call.reply.try_send(Err("offline".into())).unwrap();
    cx.run_until_parked();
    let error = cx.debug_bounds("schedule-save-error").unwrap();
    let dialog = cx.debug_bounds("modal-dialog").unwrap();
    assert!(error.top() >= dialog.top() && error.bottom() <= dialog.bottom());
    pane.read_with(cx, |this, cx| {
        assert_eq!(
            this.editor.as_ref().unwrap().build(cx),
            call.request.schedule
        );
    });
    cx.simulate_click(backdrop, Default::default());
    cx.run_until_parked();
    pane.read_with(cx, |this, _| {
        assert!(this.change.error().is_none());
        assert!(this.editor.is_none());
    });
    assert!(requests.is_empty());
}

#[gpui::test]
fn template_is_a_detached_draft_until_an_explicit_save(cx: &mut TestAppContext) {
    let (pane, requests, cx) = fixture(cx);
    cx.update(|window, cx| pane.update(cx, |this, cx| this.edit(None, true, window, cx)));
    cx.run_until_parked();
    assert!(requests.is_empty());
    pane.update(cx, |this, cx| {
        this.save(cx);
        this.save(cx);
    });
    cx.run_until_parked();
    let Command::Query(Query::CreateSchedule(call)) = requests.try_recv().unwrap() else {
        panic!("expected create")
    };
    let schedule = call.request.schedule.unwrap();
    assert_eq!(schedule.name, super::tt("scheduled.template.issueTriage"));
    assert_eq!(
        schedule.prompt,
        super::tt("scheduled.templates.issueTriage.prompt")
    );
    assert!(schedule.prompt.len() > 100);
    assert_eq!(schedule.trigger.unwrap().cron, super::timing::TRIAGE);
    assert_eq!(schedule.permission_mode, "dontAsk");
    assert!(!schedule.worktree && schedule.cwd.is_empty() && schedule.catch_up);
    assert!(requests.is_empty());
    call.reply.try_send(Err("offline".to_owned())).unwrap();
    cx.run_until_parked();
    pane.read_with(cx, |this, _| {
        assert_eq!(this.change.error(), Some("offline"));
        assert!(this.editor.is_some());
    });
}

#[gpui::test]
fn run_requires_confirmation_and_delete_requires_an_exact_name(cx: &mut TestAppContext) {
    use super::Action;
    let (pane, requests, cx) = fixture(cx);
    cx.update(|window, cx| {
        pane.update(cx, |this, cx| {
            this.act(Action::Delete, "old", window, cx);
            this.apply(Action::Delete, "old".into(), cx);
            this.confirmation = None;
            this.act(Action::Run, "old", window, cx);
            this.act(Action::Run, "old", window, cx);
        })
    });
    cx.run_until_parked();
    assert!(requests.is_empty());
    pane.update(cx, |this, cx| this.apply(Action::Run, "old".into(), cx));
    cx.run_until_parked();
    let Command::Query(Query::RunScheduleNow(call)) = requests.try_recv().unwrap() else {
        panic!("expected manual run")
    };
    assert_eq!(call.request.id, "old");
    assert!(requests.is_empty());
}

#[gpui::test]
fn queued_run_refreshes_the_open_history_without_dispatching_twice(cx: &mut TestAppContext) {
    use super::Action;
    use harness_wire::harness::agent::v1::{
        ListScheduleRunsResponse, RunScheduleNowResponse, ScheduleRun, ScheduleRunStatus,
    };

    let (pane, requests, cx) = fixture(cx);
    pane.update(cx, |this, cx| this.toggle_history("old", cx));
    cx.run_until_parked();
    let Command::Query(Query::ListScheduleRuns(history)) = requests.try_recv().unwrap() else {
        panic!("expected initial history")
    };
    history
        .reply
        .try_send(Ok(ListScheduleRunsResponse::default()))
        .unwrap();
    cx.run_until_parked();
    cx.update(|window, cx| {
        pane.update(cx, |this, cx| {
            this.act(Action::Run, "old", window, cx);
            this.apply(Action::Run, "old".into(), cx);
            this.apply(Action::Run, "old".into(), cx);
        })
    });
    cx.run_until_parked();
    let Command::Query(Query::RunScheduleNow(run)) = requests.try_recv().unwrap() else {
        panic!("expected one manual run")
    };
    run.reply
        .try_send(Ok(RunScheduleNowResponse {
            queued_on_other_device: true,
            ..Default::default()
        }))
        .unwrap();
    cx.run_until_parked();
    let Command::Query(Query::ListSchedules(list)) = requests.try_recv().unwrap() else {
        panic!("expected list refresh")
    };
    let refreshed = pane.read_with(cx, |this, _| {
        assert_eq!(
            this.change.data(),
            Some(&Some(super::tt("scheduled.status.queued")))
        );
        assert!(this.confirmation.is_none());
        this.tasks.data().unwrap().clone()
    });
    list.reply.try_send(Ok(refreshed)).unwrap();
    cx.run_until_parked();
    let Command::Query(Query::ListScheduleRuns(history)) = requests.try_recv().unwrap() else {
        panic!("expected selected history to reload")
    };
    assert_eq!(history.request.id, "old");
    history
        .reply
        .try_send(Ok(ListScheduleRunsResponse {
            runs: vec![ScheduleRun {
                id: "failed-run".into(),
                session_id: "linked".into(),
                status: ScheduleRunStatus::Failed as i32,
                summary: "Stopped".into(),
                error: "No connection".into(),
                ..Default::default()
            }],
        }))
        .unwrap();
    cx.run_until_parked();
    pane.read_with(cx, |this, _| {
        assert_eq!(this.history.data().unwrap().runs[0].id, "failed-run");
    });
    assert!(requests.is_empty());
}

#[gpui::test]
fn empty_schedule_keeps_manual_setup_between_notice_and_template(cx: &mut TestAppContext) {
    use gpui::{px, size};

    let (pane, requests, cx) = fixture(cx);
    pane.update(cx, |this, cx| this.refresh(cx));
    cx.run_until_parked();
    let Command::Query(Query::ListSchedules(list)) = requests.try_recv().unwrap() else {
        panic!("expected list refresh")
    };
    list.reply
        .try_send(Ok(ListSchedulesResponse {
            enabled: true,
            synced: true,
            ..Default::default()
        }))
        .unwrap();
    for width in [320., 1440.] {
        cx.simulate_resize(size(px(width), px(900.)));
        cx.run_until_parked();
        let notice = cx.debug_bounds("schedule-notice").unwrap();
        let empty = cx.debug_bounds("schedule-empty").unwrap();
        let template = cx.debug_bounds("schedule-template").unwrap();
        assert!(empty.top() >= notice.bottom());
        assert!(template.top() >= empty.bottom());
        let clock = cx.debug_bounds("inline-empty-icon").unwrap();
        let hint = cx.debug_bounds("empty-description").unwrap();
        assert_eq!(clock.top() - empty.top(), px(40.));
        assert_eq!(clock.size, size(px(56.), px(56.)));
        assert!(hint.top() > clock.bottom());
        assert!(empty.bottom() - hint.bottom() >= px(12. + 30. + 40.));
    }
    assert!(requests.is_empty());
}

#[gpui::test]
fn task_actions_fit_below_the_toolbar_at_sidebar_and_page_widths(cx: &mut TestAppContext) {
    use gpui::{px, size};
    let (_pane, requests, cx) = fixture(cx);
    for width in [320., 900.] {
        cx.simulate_resize(size(px(width), px(600.)));
        cx.run_until_parked();
        let toolbar = cx.debug_bounds("schedule-toolbar").unwrap();
        let actions = cx.debug_bounds("schedule-actions-old").unwrap();
        assert!(actions.top() >= toolbar.bottom());
        assert!(actions.left() >= px(0.) && actions.right() <= px(width));
        assert!(actions.size.width >= px(5. * 26.));
    }
    assert!(requests.is_empty());
}
