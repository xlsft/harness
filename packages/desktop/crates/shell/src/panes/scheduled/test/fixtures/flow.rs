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
