use super::{Input, ListSimulatorsResponse, PaneContext, Simulator, SimulatorDevice, open};
use gpui::{TestAppContext, WeakEntity};
use harness_actions::{Command, Query, Service, StreamQuery};
use harness_session::Session;
use harness_wire::harness::agent::v1::{SessionInfo, SubscribeResponse};
use std::sync::{Arc, RwLock};

fn fixture(remote: bool) -> (PaneContext, async_channel::Receiver<Command>) {
    let (commands, requests) = async_channel::bounded(8);
    let mut session = Session::new("session");
    session.apply(SubscribeResponse {
        session: Some(SessionInfo {
            id: "session".into(),
            remote,
            ..Default::default()
        }),
        ..Default::default()
    });
    let context = PaneContext {
        service: Service::new(commands),
        session_id: "session".into(),
        session: Some(Arc::new(RwLock::new(session))),
        section: None,
        shell: WeakEntity::new_invalid(),
    };
    (context, requests)
}

#[gpui::test]
fn remote_session_never_lists_local_devices(cx: &mut TestAppContext) {
    let (context, requests) = fixture(true);
    let cx = cx.add_empty_window();
    let _pane = cx.update(|window, cx| open(context, window, cx));
    cx.run_until_parked();
    assert!(requests.is_empty());
}

#[gpui::test]
fn switching_devices_cancels_old_frames_and_queued_input(cx: &mut TestAppContext) {
    let (context, requests) = fixture(false);
    let cx = cx.add_empty_window();
    let pane = cx
        .update(|window, cx| open(context, window, cx))
        .downcast::<Simulator>()
        .ok()
        .unwrap();
    cx.run_until_parked();
    let Command::Query(Query::ListSimulators(list)) = requests.try_recv().unwrap() else {
        panic!("expected device list")
    };
    list.reply
        .try_send(Ok(ListSimulatorsResponse {
            devices: ["one", "two"]
                .map(|id| SimulatorDevice {
                    udid: id.into(),
                    state: "Booted".into(),
                    available: true,
                    ..Default::default()
                })
                .into(),
            ..Default::default()
        }))
        .unwrap();
    cx.run_until_parked();
    let Command::Stream(StreamQuery::WatchSimulator(first)) = requests.try_recv().unwrap() else {
        panic!("expected first screen")
    };
    assert_eq!(first.request.udid, "one");
    pane.update(cx, |this, cx| {
        this.send(Input::Button("home".into()), cx);
        this.send(Input::Button("lock".into()), cx);
    });
    cx.run_until_parked();
    let Command::Query(Query::SimulatorInput(press)) = requests.try_recv().unwrap() else {
        panic!("expected first button")
    };
    assert_eq!(press.request.udid, "one");
    assert_eq!(press.request.input, Some(Input::Button("home".into())));
    assert!(requests.is_empty());
    pane.update(cx, |this, cx| this.select("two".into(), cx));
    cx.run_until_parked();
    assert!(first.reply.is_closed());
    assert!(press.reply.is_closed());
    let Command::Stream(StreamQuery::WatchSimulator(second)) = requests.try_recv().unwrap() else {
        panic!("expected second screen")
    };
    assert_eq!(second.request.udid, "two");
    assert!(requests.is_empty());
    drop(pane);
    cx.update(|_, _| {});
    cx.run_until_parked();
    assert!(second.reply.is_closed());
}
