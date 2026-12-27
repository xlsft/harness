use super::*;
use gpui::TestAppContext;
use harness_actions::{Command, Query, Service};
use harness_wire::harness::agent::v1::BrowserTab;
use serde_json::json;
use std::task::Waker;

#[path = "pressure.rs"]
mod pressure;
#[path = "reconnect.rs"]
mod reconnect;
#[path = "resume.rs"]
mod resume;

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

struct Viewer<'a> {
    pane: gpui::Entity<Browser>,
    cx: &'a mut gpui::VisualTestContext,
    requests: async_channel::Receiver<Command>,
    out: async_channel::Sender<Frame>,
    commands: async_channel::Receiver<Frame>,
}

fn viewer(cx: &mut TestAppContext, capacity: usize) -> Viewer<'_> {
    cx.update(harness_input::init);
    let cx = cx.add_empty_window();
    let (ctx, requests) = fixture();
    let pane = cx
        .update(|window, cx| super::super::open(ctx.clone(), window, cx))
        .downcast::<Browser>()
        .ok()
        .unwrap();
    attach_viewer(pane, cx, (ctx, requests), capacity)
}

fn attach_viewer(
    pane: gpui::Entity<Browser>,
    cx: &mut gpui::VisualTestContext,
    (ctx, requests): (PaneContext, async_channel::Receiver<Command>),
    capacity: usize,
) -> Viewer<'_> {
    use harness_actions::socket::Socket;
    use harness_session::Session;
    use harness_wire::harness::agent::v1::{OpenBrowserResponse, SessionInfo, SubscribeResponse};
    use std::sync::{Arc, RwLock};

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
            pane.ctx = ctx.clone();
            pane.ctx.session = Some(Arc::new(RwLock::new(session)));
            pane.reader = Some(cx.spawn_in(window, async move |pane, cx| {
                connect(&ctx, &pane, cx, &mut None).await.unwrap();
            }));
        })
    });
    cx.run_until_parked();
    let Command::Query(Query::OpenSessionBrowser(open)) = requests.try_recv().unwrap() else {
        panic!("expected browser open")
    };
    open.reply
        .try_send(Ok(Some(OpenBrowserResponse {
            state: Some(state("a", "https://example.org/a")),
            ticket: "once".into(),
        })))
        .unwrap();
    cx.run_until_parked();
    let Command::Socket(socket) = requests.try_recv().unwrap() else {
        panic!("expected browser socket")
    };
    let (input, commands) = async_channel::bounded(4);
    let (out, output) = async_channel::bounded(capacity);
    assert!(socket.reply.try_send(Ok(Socket { input, output })).is_ok());
    Viewer {
        pane,
        cx,
        requests,
        out,
        commands,
    }
}

#[gpui::test]
fn switching_tabs_retires_old_input_and_keeps_the_new_pages_only_frame(cx: &mut TestAppContext) {
    use gpui::{CursorStyle, size};
    let Viewer {
        pane,
        cx,
        requests,
        out,
        commands,
    } = viewer(cx, 8);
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
    cx.update(|window, cx| {
        pane.update(cx, |pane, cx| {
            pane.dock(
                &json!({
                    "id":"tools", "x":0, "y":0, "width":320, "height":480,
                    "outerWidth":640, "outerHeight":480
                }),
                window,
                cx,
            );
            pane.inspector.as_ref().unwrap().focus.focus(window);
        });
    });
    let wheel = || json!({"type":"mouse","event":"wheel","x":10,"y":10,"deltaY":12});
    pane.update(cx, |pane, cx| {
        assert!(pane.send(json!({"type":"switchTab","tab":"b"}), cx));
        assert_eq!(pane.surface.dimensions(), Some(size(320., 480.)));
        assert!(!pane.send(wheel(), cx));
        assert!(!pane.send(json!({"type":"mouse","event":"move","x":10,"y":10}), cx));
        assert!(!pane.send(json!({"type":"paste","text":"old"}), cx));
    });
    let Frame::Text(command) = commands.try_recv().unwrap() else {
        panic!("expected switch")
    };
    assert_eq!(
        serde_json::from_str::<Value>(&command).unwrap(),
        json!({"type":"switchTab","tab":"b"})
    );
    assert!(commands.is_empty());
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
    cx.update(|window, cx| {
        let browser = pane.read(cx);
        assert!(browser.inspector.is_none());
        assert!(browser.focus.is_focused(window));
    });
    pane.update(cx, |pane, cx| assert!(pane.send(wheel(), cx)));
    let Frame::Text(command) = commands.try_recv().unwrap() else {
        panic!("expected resumed wheel")
    };
    assert_eq!(serde_json::from_str::<Value>(&command).unwrap(), wheel());
    let change = |id: &str, url: &str| {
        push(Frame::Text(
            json!({"type":"state","state":{"sessionId":"s","activeTabId":id,"tabs":[{"tabId":id,"url":url}]}}).to_string()
        ));
    };
    change("b", "https://example.org/b");
    cursor("b", "pointer");
    change("b", "https://example.org/new");
    cx.run_until_parked();
    pane.read_with(cx, |pane, _| {
        assert_eq!(pane.surface.cursor_style(), CursorStyle::Arrow);
    });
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
    cx.run_until_parked();
    pane.read_with(cx, |pane, _| {
        assert_eq!(pane.surface.cursor_style(), CursorStyle::IBeam);
    });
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
    pane.update(cx, |pane, cx| {
        assert!(pane.send(json!({"type":"switchTab","tab":"missing"}), cx));
    });
    push(Frame::Text(json!({"type":"error"}).to_string()));
    cx.run_until_parked();
    assert!(
        out.is_closed(),
        "ambiguous switch failure must retire the socket"
    );
    pane.update(cx, |pane, cx| assert!(!pane.send(wheel(), cx)));
    pane.update_in(cx, |browser, window, cx| {
        assert!(browser.focus.is_focused(window));
        browser.accept(state("b", "about:blank"), window, cx);
        assert!(browser.address.focus_handle(cx).is_focused(window));
        assert!(browser.address.read(cx).value().is_empty());
        browser.focus.focus(window);
        browser.accept(state("blank", "about:blank"), window, cx);
        assert!(browser.address.focus_handle(cx).is_focused(window));
        let other = cx.focus_handle();
        other.focus(window);
        assert!(browser.begin_reconnect(window, cx));
        assert!(browser.switching.is_none());
        browser.accept(state("other", "about:blank"), window, cx);
        assert!(other.is_focused(window));
    });
}

#[gpui::test]
fn socket_refresh_preserves_the_address_only_for_the_same_visible_tab(cx: &mut TestAppContext) {
    use gpui::EntityInputHandler;

    let Viewer {
        pane,
        cx,
        requests,
        out,
        commands: _commands,
    } = viewer(cx, 4);
    cx.run_until_parked();
    let address = pane.read_with(cx, |browser, _| browser.address.clone());
    address.update_in(cx, |input, window, cx| {
        input.focus_handle(cx).focus(window);
        input.set_value("", window, cx);
        input.replace_and_mark_text_in_range(None, "draft", Some(1..4), window, cx);
    });

    for (id, url) in [
        ("a", "https://example.org/redirect"),
        ("b", "https://example.org/b"),
    ] {
        let message =
            json!({"type":"state","state":{"sessionId":"s","tabs":[{"tabId":id,"url":url}]}});
        assert!(out.try_send(Frame::Text(message.to_string())).is_ok());
        cx.run_until_parked();
        let Command::Query(Query::ListBrowserTabs(refresh)) = requests.try_recv().unwrap() else {
            panic!("expected a typed tab snapshot");
        };
        pane.update(cx, |browser, cx| {
            assert_eq!(browser.state.is_some(), id == "a");
            if id == "b" {
                assert!(!browser.send(json!({"type":"paste","text":"stale"}), cx));
            }
        });
        let mut snapshot = state(id, url);
        snapshot.active_tab_id.clear();
        refresh
            .reply
            .try_send(Ok(ListBrowserTabsResponse {
                state: Some(snapshot),
            }))
            .unwrap();
        cx.run_until_parked();
        pane.read_with(cx, |browser, _| {
            assert_eq!(browser.tab().unwrap().tab_id, id)
        });
        address.read_with(cx, |input, _| {
            if id == "a" {
                assert_eq!(input.value(), "draft");
                assert_eq!(input.selection(), 1..4);
                assert!(input.composing());
            } else {
                assert_eq!(input.value(), url);
                assert!(!input.composing());
            }
        });
    }
}

#[gpui::test]
fn selection_acknowledges_the_first_visible_tab_without_an_active_id(cx: &mut TestAppContext) {
    let Viewer {
        pane,
        cx,
        commands,
        out: _out,
        requests: _requests,
    } = viewer(cx, 4);
    cx.run_until_parked();
    pane.update_in(cx, |browser, window, cx| {
        let select = || json!({"type":"switchTab","tab":"b"});
        assert!(browser.send(select(), cx));
        assert!(browser.switching.is_some());
        let mut snapshot = state("b", "https://example.org/b");
        snapshot.active_tab_id.clear();
        browser.accept(snapshot, window, cx);
        assert!(browser.switching.is_none());
        assert!(browser.send(select(), cx));
        assert_eq!(commands.len(), 1);
    });
}

#[gpui::test]
fn external_switch_drops_drag_observers_without_releasing_to_the_new_page(cx: &mut TestAppContext) {
    use crate::panes::browser::navigation::tabs::docked_browser;
    use gpui::MouseButton;
    let (pane, cx, commands) = docked_browser(cx, 4);
    let position = cx.debug_bounds("browser-page").unwrap().center();
    cx.simulate_mouse_down(position, MouseButton::Left, Default::default());
    cx.simulate_mouse_move(position, MouseButton::Left, Default::default());
    pane.update_in(cx, |browser, window, cx| {
        assert!(browser.pointer_captured());
        let ctx = browser.ctx.clone();
        let mut refresh = Refresh::default();
        let switch = json!({"type":"state","state":{"sessionId":"s","activeTabId":"other"}});
        assert!(!refresh.announce(&ctx, switch, browser, window, cx));
        assert!(browser.begin_reconnect(window, cx));
        assert!(!browser.pointer_captured());
    });
    cx.simulate_mouse_up(position, MouseButton::Left, Default::default());
    let Frame::Text(text) = commands.try_recv().unwrap() else {
        panic!("expected press")
    };
    assert_eq!(
        serde_json::from_str::<Value>(&text).unwrap()["event"],
        "down"
    );
    assert!(commands.is_empty());
}

#[gpui::test]
fn queued_return_to_original_page_waits_for_both_acknowledgements(cx: &mut TestAppContext) {
    let Viewer {
        pane,
        cx,
        commands,
        out,
        requests,
    } = viewer(cx, 4);
    cx.run_until_parked();
    let select = |tab: &str| json!({"type":"switchTab","tab":tab});
    let sent = |id: &str| {
        let Frame::Text(value) = commands.try_recv().unwrap() else {
            panic!("expected switch")
        };
        assert_eq!(serde_json::from_str::<Value>(&value).unwrap(), select(id));
        assert!(commands.is_empty());
    };
    let reply = |snapshot: BrowserState| {
        let Command::Query(Query::ListBrowserTabs(read)) = requests.try_recv().unwrap() else {
            panic!("expected refresh")
        };
        read.reply
            .try_send(Ok(ListBrowserTabsResponse {
                state: Some(snapshot),
            }))
            .unwrap();
    };
    pane.update(cx, |pane, cx| {
        assert!(pane.send(select("b"), cx));
        assert!(pane.send(select("c"), cx));
    });
    sent("b");
    out.try_send(Frame::Text(
        json!({"type":"state","state":{"sessionId":"s","tabs":[{"tabId":"b"}]}}).to_string(),
    ))
    .unwrap();
    out.try_send(frame("b", 640)).unwrap();
    cx.run_until_parked();
    pane.update(cx, |pane, cx| {
        assert!(pane.state.is_none());
        assert!(pane.send(select("a"), cx));
        assert!(!pane.send(json!({"type":"paste","text":"blocked"}), cx));
    });
    assert!(commands.is_empty());
    reply(state("b", "https://example.org/b"));
    cx.run_until_parked();
    sent("a");
    pane.read_with(cx, |pane, _| {
        assert_eq!(pane.surface.dimensions(), Some(gpui::size(640., 480.)))
    });
    out.try_send(Frame::Text(
        json!({"type":"state","state":{"sessionId":"s","activeTabId":"a"}}).to_string(),
    ))
    .unwrap();
    cx.run_until_parked();
    pane.update(cx, |pane, cx| {
        assert!(!pane.send(json!({"type":"key","event":"down","key":"z"}), cx));
    });
    let mut stale = state("a", "about:blank");
    stale.active_tab_id = "other".into();
    reply(stale);
    cx.run_until_parked();
    pane.read_with(cx, |pane, _| assert!(pane.switching.is_some()));
    let mut fallback = state("a", "about:blank");
    fallback.active_tab_id.clear();
    reply(fallback);
    cx.run_until_parked();
    cx.background_executor.advance_clock(SWITCH_TIMEOUT);
    cx.run_until_parked();
    pane.read_with(cx, |pane, _| {
        assert!(pane.switching.is_none());
        assert_eq!(pane.tab().unwrap().tab_id, "a");
        assert!(pane.input.is_some());
    });
    assert!(commands.is_empty());
}

#[gpui::test]
fn external_switch_retires_a_viewer_with_a_release_queued_behind_scroll(cx: &mut TestAppContext) {
    use crate::panes::browser::navigation::tabs::docked_browser;
    use gpui::MouseButton;
    let (pane, cx, commands) = docked_browser(cx, 2);
    let at = cx.debug_bounds("browser-page").unwrap().center();
    cx.simulate_mouse_down(at, MouseButton::Left, Default::default());
    pane.update(cx, |browser, cx| {
        assert!(browser.pointer_captured());
        assert!(browser.send(
            json!({"type":"mouse","event":"wheel","x":8,"y":9,"deltaX":0,"deltaY":1}),
            cx
        ));
    });
    cx.simulate_mouse_up(at, MouseButton::Left, Default::default());
    pane.update_in(cx, |browser, window, cx| {
        assert!(!browser.pointer_captured());
        assert!(browser.backlog.pending_release(None));
        let ctx = browser.ctx.clone();
        let undocked = json!({"type":"state","state":{"sessionId":"s","activeTabId":"page"}});
        assert!(Refresh::default().announce(&ctx, undocked, browser, window, cx));
        assert!(browser.inspector.is_none());
        assert!(browser.backlog.pending_release(None));
        let switched = json!({"type":"state","state":{"sessionId":"s","activeTabId":"other"}});
        assert!(!Refresh::default().announce(&ctx, switched, browser, window, cx));
        assert!(browser.begin_reconnect(window, cx));
        assert!(!browser.backlog.pending_release(None));
    });
    let Frame::Text(sent) = commands.try_recv().unwrap() else {
        panic!("expected mouse press")
    };
    assert_eq!(
        serde_json::from_str::<Value>(&sent).unwrap()["event"],
        "down"
    );
    assert!(commands.is_closed());
    assert!(commands.is_empty());
}

#[gpui::test]
fn retiring_the_inspector_reconnects_for_its_own_held_and_deferred_releases(
    cx: &mut TestAppContext,
) {
    use crate::panes::browser::navigation::tabs::docked_browser;
    use gpui::{MouseButton, point, px};
    let (pane, cx, commands) = docked_browser(cx, 2);
    let tools = cx.debug_bounds("browser-inspector").unwrap();
    let at = point(tools.center().x + px(4.), tools.center().y);
    let change = || json!({"type":"state","state":{"sessionId":"s","activeTabId":"page"},"dock":{"id":"new-tools"}});
    cx.simulate_mouse_down(at, MouseButton::Left, Default::default());
    pane.update_in(cx, |browser, window, cx| {
        let ctx = browser.ctx.clone();
        assert!(!Refresh::default().announce(&ctx, change(), browser, window, cx));
        assert!(browser.send(
            json!({"type":"mouse","event":"wheel","tab":"tools","x":8,"y":9,"deltaX":0,"deltaY":1}),
            cx
        ));
    });
    cx.simulate_mouse_up(at, MouseButton::Left, Default::default());
    pane.update_in(cx, |browser, window, cx| {
        assert!(!browser.pointer_captured());
        assert!(browser.backlog.pending_release(Some("tools")));
        let ctx = browser.ctx.clone();
        assert!(!Refresh::default().announce(&ctx, change(), browser, window, cx));
        assert!(browser.begin_reconnect(window, cx));
    });
    assert!(commands.is_closed());
    let Frame::Text(sent) = commands.try_recv().unwrap() else {
        panic!("expected mouse press")
    };
    let message: Value = serde_json::from_str(&sent).unwrap();
    assert_eq!(message["event"], "down");
    assert_eq!(message["tab"], "tools");
    assert!(commands.is_empty());
}

#[gpui::test]
fn ambiguous_page_announcement_retires_held_keys_without_a_release_on_the_next_page(
    cx: &mut TestAppContext,
) {
    use crate::panes::browser::navigation::tabs::docked_browser;
    use gpui::{KeyUpEvent, Keystroke};
    let (pane, cx, commands) = docked_browser(cx, 8);
    cx.update(|window, _| window.activate_window());
    cx.run_until_parked();
    let page = cx.debug_bounds("browser-page").unwrap();
    cx.simulate_click(page.center(), Default::default());
    cx.run_until_parked();
    while commands.try_recv().is_ok() {}
    cx.simulate_keystrokes("shift-a");
    pane.update_in(cx, |browser, window, cx| {
        assert_eq!(browser.held_keys(), 1);
        assert!(!browser.send(json!({"type":"switchTab","tab":"other"}), cx));
        let ctx = browser.ctx.clone();
        let mut refresh = Refresh::default();
        let undocked = json!({"type":"state","state":{"sessionId":"s","activeTabId":"page"}});
        assert!(refresh.announce(&ctx, undocked, browser, window, cx));
        assert!(browser.inspector.is_none());
        assert_eq!(browser.held_keys(), 1);
        let ambiguous = json!({"type":"state","state":{"sessionId":"s"}});
        assert!(!refresh.announce(&ctx, ambiguous, browser, window, cx));
        assert!(browser.begin_reconnect(window, cx));
        assert_eq!(browser.held_keys(), 0);
    });
    cx.simulate_event(KeyUpEvent {
        keystroke: Keystroke::parse("shift-a").unwrap(),
    });
    let Frame::Text(sent) = commands.try_recv().unwrap() else {
        panic!("expected key press")
    };
    let message: Value = serde_json::from_str(&sent).unwrap();
    assert_eq!(message["type"], "key");
    assert_eq!(message["event"], "down");
    assert!(commands.is_empty());
}

#[gpui::test]
fn queued_switch_deadline_starts_after_wheel_drain_and_followup_waits_for_capacity(
    cx: &mut TestAppContext,
) {
    let Viewer {
        pane,
        cx,
        commands,
        out: _out,
        requests: _requests,
    } = viewer(cx, 4);
    cx.run_until_parked();
    let select = |id: &str| json!({"type":"switchTab","tab":id});
    let wheel = json!({"type":"mouse","event":"wheel","deltaX":0,"deltaY":1});
    let receive = || {
        let Frame::Text(text) = commands.try_recv().unwrap() else {
            panic!("expected viewer input")
        };
        serde_json::from_str::<Value>(&text).unwrap()
    };
    pane.update(cx, |pane, cx| {
        for _ in 0..5 {
            assert!(pane.send(wheel.clone(), cx));
        }
        assert!(pane.send(select("b"), cx));
        assert!(pane.send(select("c"), cx));
        assert!(!pane.send(json!({"type":"devTools"}), cx));
    });
    cx.run_until_parked();
    cx.background_executor.advance_clock(SWITCH_TIMEOUT);
    cx.run_until_parked();
    assert!(!commands.is_closed());
    for _ in 0..2 {
        assert_eq!(receive(), wheel);
    }
    cx.background_executor
        .advance_clock(std::time::Duration::from_millis(16));
    cx.run_until_parked();
    assert!(commands.is_full());
    pane.update_in(cx, |pane, window, cx| {
        pane.accept(state("b", "about:blank"), window, cx);
    });
    for _ in 0..3 {
        assert_eq!(receive(), wheel);
    }
    assert_eq!(receive(), select("b"));
    cx.background_executor
        .advance_clock(std::time::Duration::from_millis(16));
    cx.run_until_parked();
    assert_eq!(receive(), select("c"));
    pane.update_in(cx, |pane, window, cx| {
        pane.accept(state("c", "about:blank"), window, cx);
        assert!(pane.switching.is_none());
    });
}

#[gpui::test]
fn unsent_selection_survives_an_unrelated_page_change(cx: &mut TestAppContext) {
    let Viewer {
        pane,
        cx,
        commands,
        out: _out,
        requests: _requests,
    } = viewer(cx, 4);
    cx.run_until_parked();
    let select = json!({"type":"switchTab","tab":"b"});
    pane.update_in(cx, |pane, window, cx| {
        for _ in 0..5 {
            assert!(pane.send(
                json!({"type":"mouse","event":"wheel","deltaX":0,"deltaY":1}),
                cx
            ));
        }
        assert!(pane.send(select.clone(), cx));
        pane.accept(state("external", "about:blank"), window, cx);
    });
    for _ in 0..4 {
        commands.try_recv().unwrap();
    }
    cx.background_executor
        .advance_clock(std::time::Duration::from_millis(16));
    cx.run_until_parked();
    let Frame::Text(text) = commands.try_recv().unwrap() else {
        panic!("expected deferred selection")
    };
    assert_eq!(serde_json::from_str::<Value>(&text).unwrap(), select);
    assert!(commands.is_empty());
}

#[gpui::test]
fn switch_timeout_drops_the_sender_and_discards_the_waiting_click(cx: &mut TestAppContext) {
    use std::time::Duration;
    let Viewer {
        pane,
        cx,
        commands,
        out: _out,
        requests: _requests,
    } = viewer(cx, 4);
    cx.run_until_parked();
    pane.update(cx, |pane, cx| {
        for tab in ["b", "c"] {
            assert!(pane.send(json!({"type":"switchTab","tab":tab}), cx));
        }
    });
    cx.run_until_parked();
    assert_eq!(commands.len(), 1);
    cx.background_executor
        .advance_clock(SWITCH_TIMEOUT - Duration::from_millis(1));
    cx.run_until_parked();
    assert!(!commands.is_closed());
    cx.background_executor
        .advance_clock(Duration::from_millis(1));
    cx.run_until_parked();
    assert!(commands.is_closed());
    pane.update_in(cx, |pane, window, cx| {
        assert!(pane.switching.is_none());
        assert_eq!(pane.notice, Some(tt("browser.connection.updateFailed")));
        pane.accept(state("b", "about:blank"), window, cx);
        assert!(!pane.send(json!({"type":"switchTab","tab":"c"}), cx));
    });
    assert_eq!(commands.len(), 1);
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

#[test]
fn a_ready_snapshot_advances_while_the_socket_producer_is_blocked() {
    let (ctx, _requests) = fixture();
    let (tx, frames) = async_channel::bounded(1);
    let mut cx = std::task::Context::from_waker(Waker::noop());
    let reply = ListBrowserTabsResponse {
        state: Some(state("b", "https://example.org/b")),
    };
    let mut refresh = Refresh {
        read: Some(Box::pin(std::future::ready(Ok(reply)))),
        ..Default::default()
    };
    assert!(tx.try_send(frame("a", 320)).is_ok());
    let mut producer = pin!(tx.send(frame("a", 321)));
    assert!(producer.as_mut().poll(&mut cx).is_pending());
    assert!(matches!(
        pin!(refresh.next(&ctx, &frames)).poll(&mut cx),
        Poll::Ready(Some(Incoming::Snapshot(Ok(_))))
    ));
    assert!(producer.as_mut().poll(&mut cx).is_pending());
    assert!(matches!(
        pin!(refresh.next(&ctx, &frames)).poll(&mut cx),
        Poll::Ready(Some(Incoming::Socket(Frame::Binary(_))))
    ));
    assert!(matches!(
        producer.as_mut().poll(&mut cx),
        Poll::Ready(Ok(()))
    ));
}
