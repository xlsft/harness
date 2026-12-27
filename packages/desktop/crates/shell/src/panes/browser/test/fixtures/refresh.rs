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

struct Viewer<'a> {
    pane: gpui::Entity<Browser>,
    cx: &'a mut gpui::VisualTestContext,
    requests: async_channel::Receiver<Command>,
    out: async_channel::Sender<Frame>,
    commands: async_channel::Receiver<Frame>,
}

fn viewer(cx: &mut TestAppContext, capacity: usize) -> Viewer<'_> {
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

// Headless socket-to-surface throughput. Wall time includes dispatch, decode and
// replacement, excluding JPEG creation, networking, GPU upload and presentation.
// cargo test --release --locked -p harness-shell --lib browser_framebench -- --ignored --nocapture --test-threads=1
#[gpui::test(seed = 14)]
#[ignore = "release-only browser stream measurement"]
fn browser_framebench(cx: &mut TestAppContext) {
    use super::super::surface::fixtures::envelope;
    use image::codecs::jpeg::JpegEncoder;
    use std::{cell::RefCell, rc::Rc, time::Instant};

    const CAPACITY: usize = 4;
    const SAMPLES: usize = 120;
    let Viewer {
        pane,
        cx,
        requests,
        out,
        commands: _commands,
    } = viewer(cx, CAPACITY);
    cx.run_until_parked();
    // One more tag than socket slots distinguishes the last frame of consecutive bursts.
    const WIDTH: u32 = 1280;
    const HEIGHT: u32 = 800;
    const SCALE: u32 = 2;
    let width = |index: usize| WIDTH + (index % (CAPACITY + 1)) as u32;
    let images: Vec<_> = (0..=CAPACITY)
        .map(|index| {
            let raster = image::RgbImage::from_fn(width(index) * SCALE, HEIGHT * SCALE, |x, y| {
                let shade = if y % 24 < 3 || x % 96 < 2 { 172 } else { 31 };
                image::Rgb([shade, (x / 8) as u8, (y / 4) as u8])
            });
            let mut jpeg = Vec::new();
            JpegEncoder::new_with_quality(&mut jpeg, 85)
                .encode_image(&raster)
                .unwrap();
            jpeg
        })
        .collect();
    let packet = |tab: &str, index: usize| {
        Frame::Binary(envelope(
            tab,
            width(index),
            HEIGHT,
            "image/jpeg",
            &images[index % images.len()],
        ))
    };
    let accepted = Rc::new(RefCell::new(Vec::<(u32, Instant)>::new()));
    let _subscription = cx.update(|_, cx| {
        let accepted = accepted.clone();
        cx.observe(&pane, move |pane, cx| {
            if let Some(css) = pane.read(cx).surface.dimensions() {
                let mut seen = accepted.borrow_mut();
                let width = css.width as u32;
                if seen.last().is_none_or(|(previous, _)| *previous != width) {
                    seen.push((width, Instant::now()));
                }
            }
        })
    });
    let push = |frame| assert!(out.try_send(frame).is_ok());
    let expect = |index: usize, count: usize, start: Instant, cx: &gpui::VisualTestContext| {
        assert!(out.is_empty());
        assert_eq!(
            pane.read_with(cx, |pane, _| pane.surface.dimensions()),
            Some(gpui::size(width(index) as f32, HEIGHT as f32))
        );
        let observed = accepted.borrow();
        assert_eq!(observed.len(), count);
        let (tag, observed_at) = observed.last().unwrap();
        assert_eq!(*tag, width(index));
        observed_at.checked_duration_since(start).unwrap()
    };

    let first = packet("a", CAPACITY);
    let start = Instant::now();
    push(first);
    cx.run_until_parked();
    let first_us = expect(CAPACITY, 1, start, cx).as_micros();
    println!(
        "browser_framebench first_raster={}x{} scale={SCALE} jpeg_quality=85 bytes={} first_static_us={first_us}",
        width(CAPACITY) * SCALE,
        HEIGHT * SCALE,
        images[CAPACITY].len()
    );

    for run in 1..=3 {
        for burst in [1, CAPACITY] {
            accepted.borrow_mut().clear();
            let mut times = Vec::with_capacity(SAMPLES);
            let mut elapsed = std::time::Duration::ZERO;
            for sample in 0..SAMPLES {
                let first = sample * burst;
                let frames: Vec<_> = (0..burst)
                    .map(|offset| packet("a", first + offset))
                    .collect();
                let start = Instant::now();
                for frame in frames {
                    push(frame);
                }
                assert_eq!(out.len(), burst);
                cx.run_until_parked();
                elapsed += start.elapsed();
                times.push(expect(first + burst - 1, sample + 1, start, cx));
            }
            times.sort_unstable();
            let us = |p: usize| times[(SAMPLES * p).div_ceil(100) - 1].as_micros();
            println!(
                "browser_framebench run={run} burst={burst} submitted={} observed={} queued_per_batch={burst} batches_per_second={:.2} enqueue_to_observer_p50_us={} enqueue_to_observer_p95_us={} enqueue_to_observer_p99_us={} enqueue_to_observer_worst_us={}",
                SAMPLES * burst,
                accepted.borrow().len(),
                SAMPLES as f64 / elapsed.as_secs_f64(),
                us(50),
                us(95),
                us(99),
                us(100)
            );
        }
    }

    accepted.borrow_mut().clear();
    push(packet("a", 0));
    push(Frame::Text(
        json!({"type":"state","state":{"sessionId":"s","activeTabId":"b"}}).to_string(),
    ));
    push(packet("a", 1));
    push(packet("b", 2));
    cx.run_until_parked();
    assert!(accepted.borrow().is_empty());
    let Command::Query(Query::ListBrowserTabs(call)) = requests.try_recv().unwrap() else {
        panic!("expected one active tab lookup");
    };
    let mut stale_drain = std::time::Duration::ZERO;
    for _ in 0..SAMPLES / CAPACITY {
        let frames: Vec<_> = (0..CAPACITY).map(|i| packet("a", i % 2)).collect();
        let start = Instant::now();
        for frame in frames {
            push(frame);
        }
        assert_eq!(out.len(), CAPACITY);
        cx.run_until_parked();
        stale_drain += start.elapsed();
        assert!(out.is_empty());
    }
    let stale_us = stale_drain.as_micros();
    assert!(accepted.borrow().is_empty());
    assert!(requests.is_empty());
    let snapshot = ListBrowserTabsResponse {
        state: Some(state("b", "https://example.org/b")),
    };
    let start = Instant::now();
    call.reply.try_send(Ok(snapshot)).unwrap();
    cx.run_until_parked();
    let switch_us = expect(2, 1, start, cx).as_micros();
    println!(
        "browser_framebench stale_submitted={SAMPLES} stale_observed=0 stale_drain_us={stale_us} approval_to_static_us={switch_us}"
    );
}
