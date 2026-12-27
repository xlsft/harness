use std::cell::Cell;
use std::sync::{Arc, RwLock};

use super::{Pane, Shell};
use crate::Update;
use gpui::{TestAppContext, div, prelude::*, px, size};
use harness_session::Session;
use harness_transcript::{EventPresentation, Transcript};
use harness_wire::harness::agent::v1::{
    SessionEvent, SessionInfo, SubscribeResponse, session_event::Event,
};
use harness_workspace::Placement;

thread_local! {
    static SHELL: Cell<usize> = const { Cell::new(0) };
    static ROW: Cell<usize> = const { Cell::new(0) };
}

pub(crate) fn record_shell_render() {
    SHELL.set(SHELL.get() + 1);
}

static PRESENTERS: &[EventPresentation] = &[EventPresentation {
    id: "test.redraw",
    placement: |event| matches!(event, Event::TaskStarted(_)).then_some(Placement::Inline),
    render: |_, _| {
        ROW.set(ROW.get() + 1);
        div().h(px(24.)).child("Activity")
    },
}];

#[gpui::test]
fn browser_invalidations_leave_a_stable_transcript_alone(cx: &mut TestAppContext) {
    cx.update(harness_input::init);
    let (commands, _requests) = async_channel::bounded(32);
    let (_events, updates) = async_channel::bounded(1);
    let (shell, cx) = cx.add_window_view(|window, cx| {
        Shell::new(
            commands,
            updates,
            Transcript::new(Default::default()).with_events(PRESENTERS),
            window,
            cx,
            |_, _| unreachable!(),
        )
    });
    cx.simulate_resize(size(px(1800.), px(900.)));
    let mut session = Session::new("chat");
    session.apply(SubscribeResponse {
        session: Some(SessionInfo {
            id: "chat".into(),
            ..Default::default()
        }),
        ..Default::default()
    });
    session.apply(SubscribeResponse {
        event: Some(SessionEvent {
            seq: 1,
            session_id: "chat".into(),
            event: Some(Event::TaskStarted(Default::default())),
            ..Default::default()
        }),
        ..Default::default()
    });
    ROW.set(0);
    let (browser, transcript) = cx.update(|window, cx| {
        shell.update(cx, |shell, cx| {
            shell.apply(Update::Connected(Default::default()), window, cx);
            shell.apply(Update::Opening("chat".into()), window, cx);
            shell.apply(Update::Session(Arc::new(RwLock::new(session))), window, cx);
            shell.open_pane(Pane::Browser, window, cx);
            (
                shell.panes.views[&Pane::Browser].entity_id(),
                shell.transcript.entity_id(),
            )
        })
    });
    cx.run_until_parked();
    assert!(cx.debug_bounds("pane-leaf-browser").is_some());
    assert!(ROW.replace(0) > 0, "the transcript probe must be visible");
    SHELL.set(0);
    // Match the invalidation after each accepted frame, without a socket or decoder.
    for _ in 0..30 {
        cx.update(|_, cx| cx.notify(browser));
        cx.run_until_parked();
    }
    let draws = SHELL.replace(0);
    let rows = ROW.replace(0);
    assert!(draws > 0, "the test host did not redraw the shell");
    cx.update(|_, cx| cx.notify(transcript));
    cx.run_until_parked();
    assert!(
        ROW.get() > 0,
        "direct invalidation must still render the row, shell renders {}",
        SHELL.get()
    );
    assert_eq!(
        rows, 0,
        "30 browser notifications caused {draws} shell renders"
    );
}
