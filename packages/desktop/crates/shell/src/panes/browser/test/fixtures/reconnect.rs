use super::{
    Command, Frame, ListBrowserTabsResponse, Phase, Query, TestAppContext, Viewer, frame, state,
    viewer,
};
use harness_actions::socket::Socket;
use harness_wire::harness::agent::v1::{
    BrowserAvailability, GetBrowserAvailabilityResponse, OpenBrowserResponse,
    browser_viewport::Preset,
};
use serde_json::json;
use std::time::Duration;

pub(super) fn restart(view: &mut Viewer<'_>) {
    let Viewer {
        pane, cx, requests, ..
    } = view;
    let cx = &mut **cx;
    cx.run_until_parked();
    pane.update_in(cx, |browser, window, cx| {
        browser.pick_viewport(Preset::Mobile, cx);
        browser.start(window, cx);
    });
    cx.run_until_parked();
    let Command::Query(Query::GetBrowserAvailability(check)) = requests.try_recv().unwrap() else {
        panic!("expected availability")
    };
    check
        .reply
        .try_send(Ok(GetBrowserAvailabilityResponse {
            availability: Some(BrowserAvailability {
                available: true,
                ..Default::default()
            }),
        }))
        .unwrap();
    cx.run_until_parked();
}

#[gpui::test]
fn ticket_and_handshake_retries_retain_launch_options_only_until_open(cx: &mut TestAppContext) {
    let mut view = viewer(cx, 4);
    restart(&mut view);
    let Viewer {
        pane,
        cx,
        requests,
        out: _old,
        commands: _commands,
    } = view;
    let open = || {
        let Command::Query(Query::OpenSessionBrowser(call)) = requests.try_recv().unwrap() else {
            panic!("expected ticket request")
        };
        call
    };
    let socket = || {
        let Command::Socket(call) = requests.try_recv().unwrap() else {
            panic!("expected socket")
        };
        call
    };
    let first = open();
    assert_eq!(
        first.request.viewport.unwrap().preset,
        Preset::Mobile as i32
    );
    first
        .reply
        .try_send(Err("temporarily unavailable".into()))
        .unwrap();
    cx.run_until_parked();
    for (delay, ticket) in [(250, "once"), (500, "fresh")] {
        pane.read_with(cx, |pane, _| {
            assert!(matches!(pane.phase, Phase::Reconnecting))
        });
        cx.background_executor
            .advance_clock(Duration::from_millis(delay - 1));
        cx.run_until_parked();
        assert!(requests.is_empty());
        cx.background_executor
            .advance_clock(Duration::from_millis(1));
        cx.run_until_parked();
        let next = open();
        assert_eq!(
            next.request.viewport,
            if ticket == "once" {
                first.request.viewport
            } else {
                None
            }
        );
        next.reply
            .try_send(Ok(Some(OpenBrowserResponse {
                ticket: ticket.into(),
                state: Some(state("a", "https://example.org/a")),
            })))
            .unwrap();
        cx.run_until_parked();
        let handshake = socket();
        assert_eq!(handshake.request.1, ticket);
        if ticket == "once" {
            assert!(
                handshake
                    .reply
                    .try_send(Err("transport lost".into()))
                    .is_ok()
            );
            cx.run_until_parked();
            continue;
        }
        let (input, _commands) = async_channel::bounded(4);
        let (out, output) = async_channel::bounded(4);
        assert!(
            handshake
                .reply
                .try_send(Ok(Socket { input, output }))
                .is_ok()
        );
        cx.run_until_parked();
        pane.read_with(cx, |pane, _| assert!(matches!(pane.phase, Phase::Watching)));
        out.try_send(Frame::Text(
            json!({"type":"closed","reason":"closed"}).to_string(),
        ))
        .unwrap();
        cx.run_until_parked();
        pane.read_with(cx, |pane, _| assert!(matches!(pane.phase, Phase::Stopped)));
    }
    cx.background_executor
        .advance_clock(Duration::from_secs(10));
    cx.run_until_parked();
    assert!(requests.is_empty());
}

#[gpui::test]
fn failed_metadata_lookup_keeps_the_only_waiting_frame_and_close_beats_a_second_mismatch(
    cx: &mut TestAppContext,
) {
    let Viewer {
        pane,
        cx,
        requests,
        out,
        commands: _commands,
    } = viewer(cx, 8);
    cx.run_until_parked();
    let push = |value: serde_json::Value| out.try_send(Frame::Text(value.to_string())).unwrap();
    let lookup = || {
        let Command::Query(Query::ListBrowserTabs(call)) = requests.try_recv().unwrap() else {
            panic!("expected metadata lookup")
        };
        call
    };
    for bad in [
        json!(null),
        json!({"activeTabId":123}),
        json!({"sessionId":"other"}),
        json!({"tabs":"invalid"}),
    ] {
        push(json!({"type":"state","state":bad}));
    }
    cx.run_until_parked();
    assert!(requests.is_empty());
    pane.read_with(cx, |pane, _| assert_eq!(pane.tab().unwrap().tab_id, "a"));
    push(json!({"type":"state","state":{"sessionId":"s","activeTabId":"b"}}));
    out.try_send(frame("b", 640)).unwrap();
    cx.run_until_parked();
    lookup()
        .reply
        .try_send(Err("transient failure".into()))
        .unwrap();
    cx.run_until_parked();
    pane.read_with(cx, |pane, _| assert!(pane.surface.dimensions().is_none()));
    lookup()
        .reply
        .try_send(Ok(ListBrowserTabsResponse {
            state: Some(state("b", "https://example.org/b")),
        }))
        .unwrap();
    cx.run_until_parked();
    pane.read_with(cx, |pane, _| {
        assert_eq!(pane.surface.dimensions(), Some(gpui::size(640., 480.)))
    });
    push(json!({"type":"state","state":{"sessionId":"s","activeTabId":"c"}}));
    cx.run_until_parked();
    lookup().reply.try_send(Ok(Default::default())).unwrap();
    cx.run_until_parked();
    lookup().reply.try_send(Ok(Default::default())).unwrap();
    push(json!({"type":"closed","reason":"closed"}));
    cx.run_until_parked();
    assert!(out.is_closed());
    assert!(requests.is_empty());
}
