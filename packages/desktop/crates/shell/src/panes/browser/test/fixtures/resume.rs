use super::{
    Command, Phase, Query, Service, TestAppContext, Viewer, reconnect::restart, retry_delay, state,
    tt, viewer,
};
use harness_actions::Call;
use harness_wire::harness::agent::v1::{
    OpenBrowserRequest, OpenBrowserResponse, browser_viewport::Preset,
};

fn open(view: &Viewer<'_>) -> Box<Call<OpenBrowserRequest, Option<OpenBrowserResponse>>> {
    let Command::Query(Query::OpenSessionBrowser(call)) = view.requests.try_recv().unwrap() else {
        panic!("expected ticket request")
    };
    assert_eq!(call.request.session_id, "s");
    assert_eq!(call.request.viewport.unwrap().preset, Preset::Mobile as i32);
    call
}

fn retry_open(view: &mut Viewer<'_>) {
    for attempt in 0..8 {
        open(view).reply.try_send(Ok(None)).unwrap();
        view.cx.run_until_parked();
        assert!(view.requests.is_empty());
        view.cx
            .background_executor
            .advance_clock(retry_delay(attempt).unwrap());
        view.cx.run_until_parked();
    }
}

fn exhaust(view: &mut Viewer<'_>) {
    retry_open(view);
    open(view).reply.try_send(Ok(None)).unwrap();
    view.cx.run_until_parked();
}

fn resume(view: &Viewer<'_>) -> Box<Call<String, ()>> {
    let Command::Query(Query::ResumeBrowserSession(call)) = view.requests.try_recv().unwrap()
    else {
        panic!("expected one session resume")
    };
    assert_eq!(call.request, "s");
    assert!(view.requests.is_empty());
    call
}

fn failed(view: &Viewer<'_>, expected: &str) {
    view.pane.read_with(&*view.cx, |pane, _| {
        assert!(matches!(&pane.phase, Phase::Failed(message) if message == expected));
        assert!(pane.input.is_none());
    });
    assert!(view.requests.is_empty());
}

#[gpui::test]
fn not_open_resumes_once_and_preserves_the_original_launch_options(cx: &mut TestAppContext) {
    let mut view = viewer(cx, 4);
    restart(&mut view);
    exhaust(&mut view);
    resume(&view).reply.try_send(Ok(())).unwrap();
    view.cx.run_until_parked();
    open(&view)
        .reply
        .try_send(Ok(Some(OpenBrowserResponse {
            ticket: "renewed".into(),
            state: Some(state("a", "https://example.org/a")),
        })))
        .unwrap();
    view.cx.run_until_parked();
    let Command::Socket(handshake) = view.requests.try_recv().unwrap() else {
        panic!("expected renewed ticket")
    };
    assert_eq!(handshake.request.1, "renewed");
    assert!(view.requests.is_empty());
}

#[gpui::test]
fn exhausted_resume_does_not_create_a_second_session(cx: &mut TestAppContext) {
    let mut view = viewer(cx, 4);
    restart(&mut view);
    exhaust(&mut view);
    resume(&view).reply.try_send(Ok(())).unwrap();
    view.cx.run_until_parked();
    exhaust(&mut view);
    failed(&view, tt("browser.status.disconnected"));
}

#[gpui::test]
fn explicit_resume_failure_ends_the_reader(cx: &mut TestAppContext) {
    let mut view = viewer(cx, 4);
    restart(&mut view);
    exhaust(&mut view);
    resume(&view)
        .reply
        .try_send(Err("access denied".into()))
        .unwrap();
    view.cx.run_until_parked();
    failed(&view, "access denied");
}

#[gpui::test]
fn resumed_session_cannot_attach_to_a_different_selection(cx: &mut TestAppContext) {
    let mut view = viewer(cx, 4);
    restart(&mut view);
    exhaust(&mut view);
    let pending = resume(&view);
    view.pane
        .update(view.cx, |pane, _| pane.ctx.session_id = "other".into());
    pending.reply.try_send(Ok(())).unwrap();
    view.cx.run_until_parked();
    view.pane.read_with(view.cx, |pane, _| {
        assert!(matches!(pane.phase, Phase::Stopped));
        assert!(pane.input.is_none());
    });
    assert!(view.requests.is_empty());
}

#[gpui::test]
fn cancelling_a_blocked_resume_does_not_issue_it_when_capacity_returns(cx: &mut TestAppContext) {
    let mut view = viewer(cx, 4);
    let (tx, rx) = async_channel::bounded(1);
    view.requests = rx;
    view.pane.update(view.cx, |pane, _| {
        pane.ctx.service = Service::new(tx.clone())
    });
    restart(&mut view);
    retry_open(&mut view);
    let last = open(&view);
    assert!(tx.try_send(Command::Retry).is_ok());
    last.reply.try_send(Ok(None)).unwrap();
    view.cx.run_until_parked();
    assert!(view.requests.is_full());
    view.pane.update(view.cx, |pane, _| pane.reader = None);
    view.cx.run_until_parked();
    assert!(matches!(view.requests.try_recv(), Ok(Command::Retry)));
    view.cx.run_until_parked();
    assert!(view.requests.is_empty());
}

#[gpui::test]
fn unrelated_final_open_error_never_resumes_a_session(cx: &mut TestAppContext) {
    let mut view = viewer(cx, 4);
    restart(&mut view);
    retry_open(&mut view);
    open(&view).reply.try_send(Err("denied".into())).unwrap();
    view.cx.run_until_parked();
    failed(&view, "denied");
}
