use super::*;
use serde_json::json;

fn packet(tab: &str, id: u8) -> Packet {
    let header = json!({"tab":tab,"width":1280,"height":800}).to_string();
    let mut bytes = (header.len() as u32).to_be_bytes().to_vec();
    bytes.extend(header.as_bytes());
    bytes.push(id);
    Packet::parse(bytes).unwrap()
}

#[test]
fn busy_page_keeps_only_the_latest_frame_without_displacing_the_inspector() {
    let mut page = Surface::default();
    let mut tools = Surface::default();
    let mut page_rx = None;
    let mut tools_rx = None;
    page.offer(packet("page", 1), |rx| {
        page_rx = Some(rx);
        Task::ready(())
    });
    let page_rx = page_rx.unwrap();
    let decoding = page_rx.try_recv().unwrap();
    page.offer(packet("page", 2), |_| panic!("concurrent page decoder"));
    tools.offer(packet("tools", 3), |rx| {
        tools_rx = Some(rx);
        Task::ready(())
    });
    page.offer(packet("page", 4), |_| panic!("concurrent page decoder"));
    assert_eq!(decoding.payload(), &[1]);
    assert_eq!(page_rx.try_recv().unwrap().payload(), &[4]);
    assert!(page_rx.is_empty());
    assert_eq!(tools_rx.unwrap().try_recv().unwrap().payload(), &[3]);
}

#[gpui::test]
fn clearing_a_surface_invalidates_the_previous_decoder_even_for_the_same_tab(
    cx: &mut gpui::TestAppContext,
) {
    let mut surface = Surface::default();
    let mut old = None;
    surface.offer(packet("page", 1), |rx| {
        old = Some(rx);
        Task::ready(())
    });
    let old = old.unwrap();
    let _decoding = old.try_recv().unwrap();
    cx.update(|cx| surface.clear(None, cx));
    assert!(old.is_closed());
    let mut next = None;
    surface.offer(packet("page", 2), |rx| {
        next = Some(rx);
        Task::ready(())
    });
    assert_eq!(next.unwrap().try_recv().unwrap().payload(), &[2]);
}

#[test]
fn binary_envelope_keeps_the_original_payload_and_rejects_short_headers() {
    let header = br#"{"tab":"t1","width":1280,"height":800}"#;
    let mut frame = (header.len() as u32).to_be_bytes().to_vec();
    frame.extend(header);
    frame.extend([0xff, 0xd8, 0xff]);
    let (json, data) = split(&frame).unwrap();
    assert_eq!(json["tab"], "t1");
    assert_eq!(data, &[0xff, 0xd8, 0xff]);
    for invalid in [
        &frame[..3],
        &frame[..6],
        &[255, 255, 255, 255],
        &[0, 0, 0, 1, b'{'],
    ] {
        assert!(split(invalid).is_none());
    }
    assert!(Packet::parse(frame).unwrap().decode().is_none());
}

#[gpui::test]
fn returning_to_same_tab_and_size_rejects_a_late_decoded_frame(cx: &mut gpui::TestAppContext) {
    use super::super::fixtures::encoded;
    use crate::panes::browser::navigation::tabs::docked_browser;
    use gpui::CursorStyle;
    use std::{cell::RefCell, rc::Rc};

    let (pane, cx, _commands) = docked_browser(cx, 16);
    let frame = |tab| Packet::parse(encoded(tab, 400, 500)).unwrap();
    let (decoded, ready) = async_channel::bounded(1);
    let mut old = frame("page");
    old.decoded = Some(decoded);
    let commits = Rc::new(RefCell::new(Vec::new()));
    pane.update_in(cx, |browser, window, cx| {
        let images = commits.clone();
        browser.surface.probe = Some(Probe {
            offered: 0,
            displaced: 0,
            commit: Box::new(move |image| images.borrow_mut().push(image.id.0)),
        });
        browser.update_cursor("page", "none", cx);
        browser.receive(old, window, cx);
    });
    cx.run_until_parked();
    let release = ready.try_recv().expect("old frame must be decoded");
    let _old_worker = pane.update(cx, |browser, _| {
        // Keep the worker alive to exercise invalidation independently of task cancellation.
        let decoder = browser.surface.decoder.as_mut().unwrap();
        std::mem::replace(&mut decoder._worker, Task::ready(()))
    });
    for (id, cursor) in [("other", "pointer"), ("page", "text")] {
        pane.update_in(cx, |browser, window, cx| {
            let mut state = browser.state.clone().unwrap();
            state.active_tab_id = id.into();
            state.tabs[0].tab_id = id.into();
            browser.accept(state, window, cx);
            assert_eq!(browser.surface.cursor_style(), CursorStyle::Arrow);
            browser.update_cursor(id, cursor, cx);
            browser.receive(frame(id), window, cx);
        });
        cx.run_until_parked();
    }
    let current = commits.borrow().clone();
    assert_eq!(current.len(), 2);
    assert_ne!(current[0], current[1]);
    release.try_send(()).unwrap();
    cx.run_until_parked();
    assert!(release.is_closed());
    assert_eq!(*commits.borrow(), current);
    pane.read_with(cx, |browser, _| {
        assert_eq!(browser.surface.dimensions(), Some(size(400., 500.)));
        assert_eq!(browser.surface.cursor_style(), CursorStyle::IBeam);
    });
}
