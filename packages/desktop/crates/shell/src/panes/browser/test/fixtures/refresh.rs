use super::*;
use gpui::TestAppContext;
use harness_actions::{Command, Query, Service};
use harness_wire::harness::agent::v1::BrowserTab;
use serde_json::json;
use std::task::Waker;

fn fixture() -> (PaneContext, async_channel::Receiver<Command>) {
    let (tx, requests) = async_channel::bounded(4);
    (
        PaneContext {
            shell: WeakEntity::new_invalid(),
            service: Service::new(tx),
            session_id: "s".into(),
            session: None,
            section: None,
        },
        requests,
    )
}

#[test]
fn one_refresh_and_one_follow_up_leave_socket_control_messages_unblocked() {
    let (ctx, requests) = fixture();
    let (tx, frames) = async_channel::bounded(4);
    let mut cx = std::task::Context::from_waker(Waker::noop());
    let mut refresh = Refresh::default();
    refresh.invalidate(&ctx);
    assert!(pin!(refresh.next(&ctx, &frames)).poll(&mut cx).is_pending());
    let Command::Query(Query::ListBrowserTabs(first)) = requests.try_recv().unwrap() else {
        panic!("expected initial refresh");
    };
    for _ in 0..20 {
        refresh.invalidate(&ctx);
    }
    assert!(
        tx.try_send(Frame::Text(r#"{"type":"error"}"#.into()))
            .is_ok()
    );
    assert!(matches!(
        pin!(refresh.next(&ctx, &frames)).poll(&mut cx),
        Poll::Ready(Some(Incoming::Socket(Frame::Text(_))))
    ));
    assert!(requests.is_empty());
    first.reply.try_send(Ok(Default::default())).unwrap();
    assert!(matches!(
        pin!(refresh.next(&ctx, &frames)).poll(&mut cx),
        Poll::Ready(Some(Incoming::Snapshot(Ok(_))))
    ));
    assert!(pin!(refresh.next(&ctx, &frames)).poll(&mut cx).is_pending());
    let Command::Query(Query::ListBrowserTabs(second)) = requests.try_recv().unwrap() else {
        panic!("expected one follow-up");
    };
    assert!(requests.is_empty());
    assert!(!refresh.again);
    drop(tx);
    assert!(matches!(
        pin!(refresh.next(&ctx, &frames)).poll(&mut cx),
        Poll::Ready(None)
    ));
    drop(refresh);
    assert!(second.reply.is_closed());
}

fn state(id: &str, url: &str) -> BrowserState {
    BrowserState {
        session_id: "s".into(),
        active_tab_id: id.into(),
        running: true,
        tabs: vec![BrowserTab {
            tab_id: id.into(),
            url: url.into(),
            ..Default::default()
        }],
        ..Default::default()
    }
}

fn frame(id: &str, width: u32) -> Frame {
    Frame::Binary(super::super::surface::fixtures::encoded(id, width, 480))
}

#[gpui::test]
fn switching_tabs_retires_old_input_and_keeps_the_new_pages_only_frame(cx: &mut TestAppContext) {
    use gpui::{CursorStyle, size};
    use harness_actions::socket::Socket;
    use harness_session::Session;
    use harness_wire::harness::agent::v1::{OpenBrowserResponse, SessionInfo, SubscribeResponse};
    use std::sync::{Arc, RwLock};

    cx.update(harness_input::init);
    let cx = cx.add_empty_window();
    let (ctx, requests) = fixture();
    let pane = cx
        .update(|window, cx| super::super::open(ctx.clone(), window, cx))
        .downcast::<Browser>()
        .ok()
        .unwrap();
    cx.update(|window, cx| {
        pane.update(cx, |pane, cx| {
            let mut session = Session::new("s");
            session.apply(SubscribeResponse {
                session: Some(SessionInfo {
                    id: "s".into(),
                    ..Default::default()
                }),
                ..Default::default()
            });
            pane.ctx.session = Some(Arc::new(RwLock::new(session)));
            pane.reader = Some(cx.spawn_in(window, async move |pane, cx| {
                connect(&ctx, &pane, cx, None).await.unwrap();
            }));
        })
    });
    cx.run_until_parked();
    let Command::Query(Query::OpenBrowser(open)) = requests.try_recv().unwrap() else {
        panic!("expected browser open")
    };
    open.reply
        .try_send(Ok(OpenBrowserResponse {
            state: Some(state("a", "https://example.org/a")),
            ticket: "once".into(),
        }))
        .unwrap();
    cx.run_until_parked();
    let Command::Socket(socket) = requests.try_recv().unwrap() else {
        panic!("expected browser socket")
    };
    let (input, commands) = async_channel::bounded(4);
    let (out, output) = async_channel::bounded(8);
    assert!(socket.reply.try_send(Ok(Socket { input, output })).is_ok());
    let push = |frame| assert!(out.try_send(frame).is_ok());
    let announce = || {
        push(Frame::Text(
            json!({"type":"state","state":{"sessionId":"s","activeTabId":"b"}}).to_string(),
        ))
    };
    let cursor = |tab: &str, keyword: &str| {
        push(Frame::Text(
            json!({"type":"cursor","tab":tab,"cursor":keyword}).to_string(),
        ))
    };
    push(frame("a", 320));
    cx.run_until_parked();
    pane.read_with(cx, |pane, _| {
        assert_eq!(pane.surface.dimensions(), Some(size(320., 480.)))
    });
    push(frame("a", 400));
    announce();
    push(frame("a", 500));
    cursor("a", "pointer");
    push(frame("b", 640));
    cx.run_until_parked();
    let Command::Query(Query::ListBrowserTabs(switched)) = requests.try_recv().unwrap() else {
        panic!("expected tab refresh")
    };
    pane.update(cx, |pane, cx| {
        assert!(pane.local());
        assert!(pane.state.is_none());
        assert!(pane.surface.dimensions().is_none());
        assert_eq!(pane.surface.cursor_style(), CursorStyle::Arrow);
        assert!(!pane.send(json!({"type":"mouse","event":"down","x":10,"y":10}), cx));
    });
    assert!(commands.is_empty());
    switched
        .reply
        .try_send(Ok(ListBrowserTabsResponse {
            state: Some(state("a", "https://example.org/a")),
        }))
        .unwrap();
    cx.run_until_parked();
    pane.read_with(cx, |pane, _| {
        assert!(pane.state.is_none());
        assert!(pane.surface.dimensions().is_none());
    });
    let Command::Query(Query::ListBrowserTabs(retry)) = requests.try_recv().unwrap() else {
        panic!("expected a fresh tab snapshot")
    };
    retry
        .reply
        .try_send(Ok(ListBrowserTabsResponse {
            state: Some(state("b", "https://example.org/b")),
        }))
        .unwrap();
    cx.run_until_parked();
    pane.read_with(cx, |pane, _| {
        assert_eq!(pane.surface.dimensions(), Some(size(640., 480.)))
    });
    let change = |id: &str, url: &str| {
        push(Frame::Text(
            json!({"type":"state","state":{"sessionId":"s","activeTabId":id,"tabs":[{"tabId":id,"url":url}]}}).to_string()
        ));
    };
    change("b", "https://example.org/b");
    cursor("b", "pointer");
    change("b", "https://example.org/new");
    cx.run_until_parked();
    let Command::Query(Query::ListBrowserTabs(prior)) = requests.try_recv().unwrap() else {
        panic!("expected previous navigation")
    };
    prior.reply.try_send(Err("superseded".into())).unwrap();
    cx.run_until_parked();
    let Command::Query(Query::ListBrowserTabs(next)) = requests.try_recv().unwrap() else {
        panic!("expected new navigation")
    };
    next.reply
        .try_send(Ok(ListBrowserTabsResponse {
            state: Some(state("b", "https://example.org/new")),
        }))
        .unwrap();
    cx.run_until_parked();
    pane.read_with(cx, |pane, _| {
        assert_eq!(pane.surface.cursor_style(), CursorStyle::Arrow)
    });
    change("b", "https://example.org/last");
    cursor("b", "pointer");
    cursor("b", "text");
    push(frame("a", 720));
    cx.run_until_parked();
    let Command::Query(Query::ListBrowserTabs(navigated)) = requests.try_recv().unwrap() else {
        panic!("expected URL refresh")
    };
    navigated
        .reply
        .try_send(Ok(ListBrowserTabsResponse {
            state: Some(state("b", "https://example.org/last")),
        }))
        .unwrap();
    cx.run_until_parked();
    pane.read_with(cx, |pane, _| {
        assert_eq!(pane.surface.dimensions(), Some(size(640., 480.)));
        assert_eq!(pane.surface.cursor_style(), CursorStyle::IBeam);
    });

    change("b", "https://example.org/last");
    change("a", "https://example.org/a");
    change("b", "https://example.org/restored");
    push(frame("b", 710));
    cx.run_until_parked();
    let Command::Query(Query::ListBrowserTabs(old)) = requests.try_recv().unwrap() else {
        panic!("expected old read")
    };
    old.reply
        .try_send(Ok(ListBrowserTabsResponse {
            state: Some(state("b", "https://example.org/last")),
        }))
        .unwrap();
    cx.run_until_parked();
    pane.update(cx, |pane, cx| {
        assert!(pane.state.is_none());
        assert!(!pane.send(json!({"type":"mouse","event":"down"}), cx));
    });
    let Command::Query(Query::ListBrowserTabs(restored)) = requests.try_recv().unwrap() else {
        panic!("expected fresh read")
    };
    // A title animation can invalidate the metadata faster than RPC latency.
    // Each reply for this navigation must still advance the active surface.
    let title = |n: u32| {
        push(Frame::Text(json!({
            "type":"state",
            "state":{
                "sessionId":"s","activeTabId":"b",
                "tabs":[{"tabId":"b","url":"https://example.org/restored","title":n.to_string()}]
            }
        }).to_string()));
    };
    title(1);
    title(2);
    cx.run_until_parked();
    restored
        .reply
        .try_send(Ok(ListBrowserTabsResponse {
            state: Some(state("b", "https://example.org/restored")),
        }))
        .unwrap();
    cx.run_until_parked();
    pane.read_with(cx, |pane, _| {
        assert_eq!(pane.surface.dimensions(), Some(size(710., 480.)));
        assert_eq!(pane.tab().unwrap().url, "https://example.org/restored");
    });
    let Command::Query(Query::ListBrowserTabs(metadata)) = requests.try_recv().unwrap() else {
        panic!("expected one metadata follow-up")
    };
    assert!(requests.is_empty());
    let mut updated = state("b", "https://example.org/restored");
    updated.tabs[0].title = "2".into();
    metadata
        .reply
        .try_send(Ok(ListBrowserTabsResponse {
            state: Some(updated),
        }))
        .unwrap();
    cx.run_until_parked();
    pane.read_with(cx, |pane, _| {
        assert_eq!(pane.tab().unwrap().title, "2");
        assert_eq!(pane.surface.dimensions(), Some(size(710., 480.)));
    });
}

#[test]
fn queued_messages_can_delay_an_error_only_once() {
    let (ctx, _) = fixture();
    let (tx, frames) = async_channel::bounded(2);
    let mut cx = std::task::Context::from_waker(Waker::noop());
    let mut refresh = Refresh {
        read: Some(Box::pin(std::future::ready(Err("failure".into())))),
        ..Default::default()
    };
    assert!(tx.try_send(Frame::Text("queued".into())).is_ok());
    assert!(matches!(
        pin!(refresh.next(&ctx, &frames)).poll(&mut cx),
        Poll::Ready(Some(Incoming::Socket(_)))
    ));
    assert!(tx.try_send(Frame::Text("new".into())).is_ok());
    assert!(matches!(
        pin!(refresh.next(&ctx, &frames)).poll(&mut cx),
        Poll::Ready(Some(Incoming::Snapshot(Err(_))))
    ));
}
