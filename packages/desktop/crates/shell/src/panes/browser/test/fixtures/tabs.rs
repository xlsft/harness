use super::super::{BrowserState, Frame, PaneContext, open};
use super::{Browser, BrowserTab};
use gpui::{TestAppContext, WeakEntity};
use harness_actions::Service;
use harness_session::Session;
use harness_ui::pane::TabCommand;
use harness_wire::harness::agent::v1::{SessionInfo, SubscribeResponse};
use serde_json::{Value, json};
use std::sync::{Arc, RwLock};

fn local_session() -> Session {
    let mut session = Session::new("s");
    session.apply(SubscribeResponse {
        session: Some(SessionInfo {
            id: "s".into(),
            ..Default::default()
        }),
        ..Default::default()
    });
    session
}

#[gpui::test]
fn tab_commands_follow_live_ids_and_preserve_pinned_pages(cx: &mut TestAppContext) {
    cx.update(harness_input::init);
    let cx = cx.add_empty_window();
    let context = PaneContext {
        shell: WeakEntity::new_invalid(),
        service: Service::new(async_channel::bounded(1).0),
        session_id: "s".into(),
        session: None,
        section: None,
    };
    let pane = cx
        .update(|window, cx| open(context, window, cx))
        .downcast::<Browser>()
        .ok()
        .unwrap();
    let session = local_session();
    let (sender, commands) = async_channel::bounded(4);
    pane.update(cx, |browser, cx| {
        browser.ctx.session = Some(Arc::new(RwLock::new(session)));
        browser.input = Some(sender);
        browser.state = Some(BrowserState {
            tabs: ["a", "b", "c"]
                .map(|id| BrowserTab {
                    tab_id: id.into(),
                    url: format!("https://example.org/{id}"),
                    ..Default::default()
                })
                .into(),
            ..Default::default()
        });
        browser.tab_command(&TabCommand::Pin("c".into(), true), cx);
        browser.tab_command(&TabCommand::Duplicate("b".into()), cx);
        browser.tab_command(&TabCommand::Duplicate("missing".into()), cx);
        browser.tab_command(
            &TabCommand::Close(vec!["c".into(), "missing".into(), "a".into()]),
            cx,
        );
    });
    for expected in [
        json!({"type":"newTab","url":"https://example.org/b"}),
        json!({"type":"closeTab","tab":"a"}),
    ] {
        let Frame::Text(command) = commands.try_recv().unwrap() else {
            panic!("expected a browser command")
        };
        assert_eq!(serde_json::from_str::<Value>(&command).unwrap(), expected);
    }
    assert!(commands.is_empty());
}

fn mounted_browser(
    cx: &mut TestAppContext,
) -> (
    gpui::Entity<crate::Shell>,
    gpui::Entity<Browser>,
    async_channel::Receiver<harness_actions::Command>,
    &mut gpui::VisualTestContext,
) {
    use crate::{Shell, Update, panes::Pane};
    use harness_workspace::Registry;

    cx.update(harness_input::init);
    let (commands, requests) = async_channel::bounded(32);
    let (_events, updates) = async_channel::bounded(1);
    let (shell, cx) = cx.add_window_view(|window, cx| {
        Shell::new(
            commands,
            updates,
            Arc::new(Registry::default()),
            window,
            cx,
            |_, _| unreachable!(),
        )
    });
    // Keep the real host and its entity identity while substituting a one-tab stream.
    let (mounted, browser) = async_channel::bounded(1);
    let _observer = cx.update(|_, cx| {
        cx.observe_new::<Browser>(move |pane, _, cx| {
            pane.reader = None;
            pane.state = Some(BrowserState {
                active_tab_id: "last".into(),
                tabs: vec![BrowserTab {
                    tab_id: "last".into(),
                    ..Default::default()
                }],
                ..Default::default()
            });
            mounted.try_send(cx.entity()).unwrap();
        })
    });
    let session = local_session();
    assert!(session.caught_up());
    cx.update(|window, cx| {
        shell.update(cx, |shell, cx| {
            shell.apply(Update::Connected(Default::default()), window, cx);
            shell.apply(Update::Opening("s".into()), window, cx);
            shell.apply(Update::Session(Arc::new(RwLock::new(session))), window, cx);
            shell.open_pane(Pane::Browser, window, cx);
            assert!(shell.panes.is_open(Pane::Browser));
        });
    });
    cx.run_until_parked();
    let browser = browser.try_recv().unwrap();
    // Closing the update channel immediately replaces the session with the offline screen.
    shell.update(cx, |_, cx| {
        cx.on_release(move |_, _| drop(_events)).detach()
    });
    (shell, browser, requests, cx)
}

#[gpui::test]
fn preview_follows_browser_visibility_through_settings_inbox_and_disconnect(
    cx: &mut TestAppContext,
) {
    use crate::{Update, panes::Pane};
    let (shell, browser, _requests, cx) = mounted_browser(cx);
    cx.update(|window, _| window.activate_window());
    cx.run_until_parked();
    let preview = browser.read_with(cx, |browser, _| browser.preview.clone().unwrap());
    let polling = |cx: &mut gpui::VisualTestContext| preview.read_with(cx, |bar, _| bar.polling());
    assert!(polling(cx));
    shell.update_in(cx, |shell, window, cx| {
        shell.open_settings(None, window, cx)
    });
    cx.run_until_parked();
    assert!(!polling(cx));
    shell.update(cx, |shell, cx| {
        shell.settings = None;
        cx.notify();
    });
    cx.run_until_parked();
    assert!(polling(cx));
    shell.update_in(cx, |shell, window, cx| {
        shell.open_pane(Pane::Inbox, window, cx)
    });
    cx.run_until_parked();
    assert!(!polling(cx));
    shell.update_in(cx, |shell, window, cx| {
        shell.open_pane(Pane::Browser, window, cx)
    });
    cx.run_until_parked();
    assert!(polling(cx));
    shell.update_in(cx, |shell, window, cx| {
        shell.apply(Update::Offline("offline".into()), window, cx)
    });
    cx.run_until_parked();
    assert!(!polling(cx));
}

#[gpui::test]
fn a_retained_browser_is_hidden_behind_inbox_and_visible_on_return(cx: &mut TestAppContext) {
    use crate::panes::Pane;
    let (shell, browser, _requests, cx) = mounted_browser(cx);
    cx.update(|window, cx| {
        shell.update(cx, |shell, cx| {
            let source = browser.entity_id();
            assert!(shell.pane_visible(Pane::Browser, source, window));
            shell.open_pane(Pane::Inbox, window, cx);
            assert!(shell.panes.is_open(Pane::Browser));
            assert!(!shell.pane_visible(Pane::Browser, source, window));
            shell.open_pane(Pane::Browser, window, cx);
            assert!(shell.pane_visible(Pane::Browser, source, window));
        })
    });
}

fn mounted_page(
    cx: &mut TestAppContext,
    capacity: usize,
) -> (
    gpui::Entity<crate::Shell>,
    gpui::Entity<Browser>,
    async_channel::Receiver<harness_actions::Command>,
    async_channel::Receiver<Frame>,
    &mut gpui::VisualTestContext,
) {
    let (shell, pane, requests, cx) = mounted_browser(cx);
    cx.simulate_resize(gpui::size(gpui::px(1440.), gpui::px(900.)));
    let (input, commands) = async_channel::bounded(capacity);
    pane.update_in(cx, |browser, window, cx| {
        browser.preview = None;
        browser.phase = super::super::Phase::Watching;
        let state = browser.state.as_mut().unwrap();
        state.session_id = "s".into();
        state.running = true;
        state.tabs[0].url = "https://example.org".into();
        browser.receive(frame_packet("last", 400, 500), window, cx);
        cx.notify();
    });
    cx.run_until_parked();
    pane.update(cx, |browser, _| browser.input = Some(input));
    (shell, pane, requests, commands, cx)
}

#[gpui::test]
fn settings_block_stale_page_and_address_focus_until_dismissal(cx: &mut TestAppContext) {
    use gpui::{ClipboardItem, Focusable};
    let (shell, pane, _requests, commands, cx) = mounted_page(cx, 16);
    shell.update_in(cx, |shell, window, cx| {
        shell.open_settings(None, window, cx)
    });
    cx.run_until_parked();
    let paste = if cfg!(target_os = "macos") {
        "cmd-v"
    } else {
        "ctrl-v"
    };
    cx.update(|_, cx| cx.write_to_clipboard(ClipboardItem::new_string("private".into())));
    // Model a late focus restoration by an underlying popup, after modal mount.
    pane.update_in(cx, |browser, window, _| browser.focus.focus(window));
    cx.run_until_parked();
    cx.simulate_keystrokes(paste);
    cx.simulate_keystrokes("enter tab f12");
    assert!(commands.is_empty());
    let address = pane.read_with(cx, |browser, _| browser.address.clone());
    address.update_in(cx, |input, window, cx| {
        input.set_value("example.org", window, cx);
        input.focus_handle(cx).focus(window);
    });
    cx.run_until_parked();
    cx.simulate_keystrokes(paste);
    cx.simulate_keystrokes("enter");
    address.read_with(cx, |input, _| assert_eq!(input.value(), "example.org"));
    assert!(commands.is_empty());
    shell.update(cx, |shell, cx| {
        assert!(shell.settings.take().is_some());
        cx.notify();
    });
    cx.run_until_parked();
    pane.update_in(cx, |browser, window, _| browser.focus.focus(window));
    cx.run_until_parked();
    cx.simulate_keystrokes(paste);
    let Frame::Text(text) = commands.try_recv().unwrap() else {
        panic!("expected paste after dismissal")
    };
    assert_eq!(
        serde_json::from_str::<Value>(&text).unwrap(),
        json!({"type":"paste","text":"private"})
    );
    assert!(commands.is_empty());
}

#[gpui::test]
fn mounted_page_maps_click_and_two_page_scrolls_after_address_navigation(cx: &mut TestAppContext) {
    use gpui::{Focusable, ScrollDelta, ScrollWheelEvent, point, px};
    let (_shell, pane, _requests, commands, cx) = mounted_page(cx, 16);
    cx.update(|window, _| window.activate_window());
    let url = "http://127.0.0.1:57360/";
    let address = pane.read_with(cx, |browser, _| browser.address.clone());
    address.update_in(cx, |input, window, cx| {
        input.focus_handle(cx).focus(window);
        input.set_value(url, window, cx);
    });
    cx.run_until_parked();
    cx.simulate_keystrokes("enter");
    let read = || {
        let Frame::Text(text) = commands.try_recv().unwrap() else {
            panic!("expected page command")
        };
        serde_json::from_str::<Value>(&text).unwrap()
    };
    let navigation = std::iter::from_fn(|| (!commands.is_empty()).then(read))
        .find(|command| command["type"] == "navigate")
        .expect("submitted address");
    assert_eq!(navigation["url"], url);
    pane.update_in(cx, |browser, window, cx| {
        browser.state.as_mut().unwrap().tabs[0].url = url.into();
        browser.receive(frame_packet("last", 600, 812), window, cx);
    });
    cx.run_until_parked();
    let bounds = cx.debug_bounds("browser-page").unwrap();
    // The reference stage starts at (840,88) points on a 2x display.
    // Project its two recorded physical positions onto the current split.
    let project = |x: f32, y: f32| {
        bounds.origin
            + point(
                bounds.size.width * ((x / 2. - 840.) / 600.),
                bounds.size.height * ((y / 2. - 88.) / 812.),
            )
    };
    let button = project(2261., 230.);
    let scroll = project(2540., 884.);
    cx.simulate_click(button, Default::default());
    for _ in 0..2 {
        cx.simulate_event(ScrollWheelEvent {
            position: scroll,
            delta: ScrollDelta::Pixels(point(px(0.), px(-812.))),
            ..Default::default()
        });
    }
    let events = drag_events(&commands);
    assert_eq!(events.len(), 4, "{events:?}");
    for (command, (event, x, y)) in events.iter().zip([
        ("down", 290.5, 27.),
        ("up", 290.5, 27.),
        ("wheel", 430., 354.),
        ("wheel", 430., 354.),
    ]) {
        assert_eq!(command["event"], event);
        assert!(command.get("tab").is_none());
        assert!(
            (command["x"].as_f64().unwrap() - x).abs() < 0.25,
            "{command}"
        );
        assert!(
            (command["y"].as_f64().unwrap() - y).abs() < 0.25,
            "{command}"
        );
        if event == "wheel" {
            assert_eq!(command["deltaY"].as_f64(), Some(812.));
        }
    }
    assert!(!pane.read_with(cx, |browser, _| browser.pointer_captured()));
}

#[gpui::test]
fn hiding_a_drag_after_wheel_releases_both_inputs_without_replaying_motion(
    cx: &mut TestAppContext,
) {
    use crate::panes::Pane;
    use gpui::{KeyUpEvent, Keystroke, MouseButton, ScrollDelta, ScrollWheelEvent, point, px};
    let (shell, pane, _requests, commands, cx) = mounted_page(cx, 5);
    cx.update(|window, _| window.activate_window());
    cx.run_until_parked();
    let at = cx.debug_bounds("browser-page").unwrap().center();
    cx.simulate_mouse_down(at, MouseButton::Left, Default::default());
    cx.run_until_parked();
    cx.simulate_keystrokes("a");
    let wheel = || ScrollWheelEvent {
        position: at,
        delta: ScrollDelta::Pixels(point(px(0.), px(-1.5))),
        ..Default::default()
    };
    cx.simulate_event(wheel());
    cx.update(|window, cx| assert!(pane.read(cx).focus.is_focused(window)));
    assert_eq!(commands.len(), 3);
    // The only remaining slots belong to the key and mouse releases.
    cx.simulate_event(wheel());
    cx.simulate_mouse_move(
        at + point(px(3.), px(2.)),
        MouseButton::Left,
        Default::default(),
    );
    // Force the pending drag move into the saturated wheel queue.
    cx.simulate_event(wheel());
    shell.update_in(cx, |shell, window, cx| {
        shell.open_pane(Pane::Inbox, window, cx)
    });
    cx.run_until_parked();
    pane.read_with(cx, |browser, _| {
        assert!(!browser.pointer_captured());
        assert_eq!(browser.held_keys(), 0);
    });
    let read = || {
        let Frame::Text(text) = commands.try_recv().unwrap() else {
            panic!("expected browser command")
        };
        serde_json::from_str::<Value>(&text).unwrap()
    };
    for kind in ["mouse", "key"] {
        let command = read();
        assert_eq!(command["type"], kind);
        assert_eq!(command["event"], "down");
    }
    assert_eq!(next_wheel(&commands)["deltaY"], 1.5);
    advance_input(cx);
    let releases = [read(), read()];
    for kind in ["mouse", "key"] {
        assert!(
            releases
                .iter()
                .any(|cmd| cmd["type"] == kind && cmd["event"] == "up"),
            "{releases:?}"
        );
    }
    cx.simulate_event(wheel());
    shell.update_in(cx, |shell, window, cx| {
        shell.open_pane(Pane::Browser, window, cx)
    });
    cx.run_until_parked();
    cx.simulate_mouse_up(at, MouseButton::Left, Default::default());
    cx.simulate_event(KeyUpEvent {
        keystroke: Keystroke::parse("a").unwrap(),
    });
    while !commands.is_empty() {
        let command = read();
        assert_eq!(command["type"], "viewport", "unexpected replay {command}");
    }
}

#[gpui::test]
fn hidden_browser_drops_a_deferred_wheel_without_pointer_capture(cx: &mut TestAppContext) {
    use crate::panes::Pane;
    let (shell, pane, _requests, commands, cx) = mounted_page(cx, 2);
    pane.update(cx, |browser, cx| {
        for _ in 0..3 {
            assert!(browser.send(scroll_delta(1.), cx));
        }
    });
    shell.update_in(cx, |shell, window, cx| {
        shell.open_pane(Pane::Inbox, window, cx)
    });
    cx.run_until_parked();
    for _ in 0..2 {
        next_wheel(&commands);
    }
    advance_input(cx);
    assert!(commands.is_empty());
    assert!(
        !commands.is_closed(),
        "wheel cancellation keeps the viewer connected"
    );
}

#[gpui::test]
fn hiding_the_page_discards_its_wheel_but_retries_a_waiting_tab_selection(cx: &mut TestAppContext) {
    use crate::panes::Pane;
    let (shell, pane, _requests, commands, cx) = mounted_page(cx, 2);
    let switch = json!({"type":"switchTab","tab":"other"});
    pane.update(cx, |browser, cx| {
        for _ in 0..3 {
            assert!(browser.send(scroll_delta(1.), cx));
        }
        assert!(browser.send(switch.clone(), cx));
    });
    shell.update_in(cx, |shell, window, cx| {
        shell.open_pane(Pane::Inbox, window, cx)
    });
    cx.run_until_parked();
    for _ in 0..2 {
        next_wheel(&commands);
    }
    advance_input(cx);
    let Frame::Text(text) = commands.try_recv().unwrap() else {
        panic!("expected waiting tab selection")
    };
    assert_eq!(serde_json::from_str::<Value>(&text).unwrap(), switch);
    assert!(commands.is_empty());
}

#[gpui::test]
fn hidden_browser_keeps_only_the_release_of_a_delivered_key(cx: &mut TestAppContext) {
    use crate::panes::Pane;
    let (shell, pane, _requests, commands, cx) = mounted_page(cx, 3);
    cx.update(|window, _| window.activate_window());
    pane.update_in(cx, |browser, window, _| browser.focus.focus(window));
    cx.run_until_parked();
    cx.simulate_keystrokes("a");
    pane.update(cx, |browser, cx| {
        assert_eq!(browser.held_keys(), 1);
        for _ in 0..2 {
            assert!(browser.send(scroll_delta(1.), cx));
        }
    });
    shell.update_in(cx, |shell, window, cx| {
        shell.open_pane(Pane::Inbox, window, cx)
    });
    cx.run_until_parked();
    let read_key = |edge: &str| {
        let Frame::Text(text) = commands.try_recv().unwrap() else {
            panic!("expected key")
        };
        let event: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(event["type"], "key");
        assert_eq!(event["event"], edge);
    };
    read_key("down");
    next_wheel(&commands);
    advance_input(cx);
    read_key("up");
    assert!(commands.is_empty());
    assert!(!commands.is_closed());
}

#[gpui::test]
fn hidden_browser_never_replays_an_undelivered_press(cx: &mut TestAppContext) {
    use crate::panes::Pane;
    use gpui::MouseButton;
    let (shell, pane, _requests, commands, cx) = mounted_page(cx, 3);
    cx.update(|window, _| window.activate_window());
    cx.run_until_parked();
    pane.update(cx, |browser, cx| {
        for _ in 0..4 {
            assert!(browser.send(scroll_delta(1.), cx));
        }
    });
    let at = cx.debug_bounds("browser-page").unwrap().center();
    cx.simulate_mouse_down(at, MouseButton::Left, Default::default());
    cx.simulate_keystrokes("a");
    pane.read_with(cx, |browser, _| {
        assert!(browser.pointer_captured());
        assert_eq!(browser.held_keys(), 1);
    });
    shell.update_in(cx, |shell, window, cx| {
        shell.open_pane(Pane::Inbox, window, cx)
    });
    cx.run_until_parked();
    for _ in 0..3 {
        next_wheel(&commands);
    }
    advance_input(cx);
    pane.read_with(cx, |browser, _| {
        assert!(!browser.pointer_captured());
        assert_eq!(browser.held_keys(), 0);
    });
    assert!(commands.is_empty(), "no deferred press or orphaned release");
}

#[gpui::test]
fn mounted_fit_reprojects_a_held_pointer_until_the_second_navigation_paints(
    cx: &mut TestAppContext,
) {
    use crate::panes::Pane;
    use gpui::{MouseButton, ScrollDelta, ScrollWheelEvent, point, px, size};
    use std::time::Duration;
    let (shell, pane, _requests, commands, cx) = mounted_page(cx, 16);
    cx.update(|window, _| window.activate_window());
    let next = |event: &str| {
        std::iter::from_fn(|| commands.try_recv().ok())
            .filter_map(|frame| match frame {
                Frame::Text(s) => Some(serde_json::from_str::<Value>(&s).unwrap()),
                _ => None,
            })
            .find(|frame| frame["type"] == event || frame["event"] == event)
            .expect("expected browser command")
    };
    let navigate = |width, url: &str, cx: &mut gpui::VisualTestContext| {
        pane.update_in(cx, |browser, window, cx| {
            let mut state = browser.state.clone().unwrap();
            state.tabs[0].url = url.into();
            browser.accept(state, window, cx);
            browser.receive(frame_packet("last", width, 812), window, cx);
        });
        cx.run_until_parked();
    };
    let resize = |width, cx: &mut gpui::VisualTestContext| {
        shell.update(cx, |shell, cx| {
            shell.panes.widths.insert(Pane::Browser, px(width));
            cx.notify();
        });
        cx.run_until_parked();
        let page = cx.debug_bounds("browser-page").unwrap();
        assert_eq!(page.origin, point(px(1440. - width), px(88.)));
        assert_eq!(page.size, size(px(width), px(812.)));
        cx.background_executor
            .advance_clock(Duration::from_millis(90));
        cx.run_until_parked();
    };
    resize(600., cx);
    assert_eq!(
        next("viewport"),
        json!({"type":"viewport","preset":"custom","width":600,"height":812,"scale":2.0})
    );
    navigate(600, "https://example.org/one", cx);
    let position = point(px(1140.), px(291.));
    cx.simulate_mouse_down(position, MouseButton::Left, Default::default());
    let down = drag_events(&commands);
    assert_eq!(down.len(), 1);
    assert_eq!(down[0]["x"], 300.);
    assert_eq!(down[0]["y"], 203.);
    resize(480., cx);
    assert_eq!(
        next("viewport"),
        json!({"type":"viewport","preset":"custom","width":480,"height":812,"scale":2.0})
    );
    assert!(pane.read_with(cx, |browser, _| browser.pointer_captured()));
    cx.simulate_mouse_up(position, MouseButton::Left, Default::default());
    let up = next("up");
    // The old CSS frame is still stretched over the new 480pt stage.
    assert_eq!(up["x"], 225.);
    assert_eq!(up["y"], 203.);
    navigate(480, "https://example.org/two", cx);
    cx.simulate_click(position, Default::default());
    cx.simulate_event(ScrollWheelEvent {
        position,
        delta: ScrollDelta::Pixels(point(px(0.), px(-812.))),
        ..Default::default()
    });
    let events = drag_events(&commands);
    assert_eq!(events.len(), 3, "{events:?}");
    for (message, expected) in events.iter().zip(["down", "up", "wheel"]) {
        assert_eq!(message["event"], expected);
        assert_eq!(message["x"], 180.);
        assert_eq!(message["y"], 203.);
    }
    assert_eq!(events[2]["deltaY"], 812.);
    assert!(!pane.read_with(cx, |browser, _| browser.pointer_captured()));
}

#[gpui::test]
fn hiding_a_stationary_press_releases_once_before_switching_tabs(cx: &mut TestAppContext) {
    use crate::panes::Pane;
    use gpui::MouseButton;
    let (shell, pane, _requests, commands, cx) = mounted_page(cx, 2);
    let position = cx.debug_bounds("browser-page").unwrap().center();
    cx.simulate_mouse_down(position, MouseButton::Left, Default::default());
    let select = || json!({"type":"switchTab","tab":"other"});
    pane.update(cx, |browser, cx| {
        assert!(browser.pointer_captured());
        assert!(!browser.send(select(), cx));
    });
    shell.update_in(cx, |shell, window, cx| {
        shell.open_pane(Pane::Inbox, window, cx)
    });
    cx.run_until_parked();
    assert!(!pane.read_with(cx, |browser, _| browser.pointer_captured()));
    let events = drag_events(&commands);
    assert_eq!(events.len(), 2, "{events:?}");
    assert_eq!(events[0]["event"], "down");
    assert_eq!(events[1]["event"], "up");
    for key in ["button", "x", "y", "clickCount"] {
        assert_eq!(events[0][key], events[1][key]);
    }
    shell.update_in(cx, |shell, window, cx| {
        shell.open_pane(Pane::Browser, window, cx)
    });
    cx.run_until_parked();
    while let Ok(command) = commands.try_recv() {
        let Frame::Text(text) = command else {
            panic!("expected viewport")
        };
        assert_eq!(
            serde_json::from_str::<Value>(&text).unwrap()["type"],
            "viewport"
        );
    }
    pane.update(cx, |browser, cx| assert!(browser.send(select(), cx)));
    cx.simulate_mouse_up(position, MouseButton::Left, Default::default());
    let Frame::Text(text) = commands.try_recv().unwrap() else {
        panic!("expected tab selection")
    };
    assert_eq!(serde_json::from_str::<Value>(&text).unwrap(), select());
    assert!(commands.is_empty());
}

#[gpui::test]
fn closing_the_last_tab_dismisses_the_browser_only_after_a_successful_stop(
    cx: &mut TestAppContext,
) {
    use crate::panes::Pane;
    use harness_actions::{Command, Query};
    let (shell, browser, requests, cx) = mounted_browser(cx);
    for result in [Err("stop failed".to_owned()), Ok(Default::default())] {
        browser.update(cx, |pane, cx| {
            pane.tab_command(&TabCommand::Close(vec!["last".into()]), cx)
        });
        cx.run_until_parked();
        let call = std::iter::from_fn(|| requests.try_recv().ok())
            .find_map(|command| match command {
                Command::Query(Query::CloseBrowser(call)) => Some(call),
                _ => None,
            })
            .expect("the last tab must stop the session browser");
        assert_eq!(call.request.session_id, "s");
        shell.read_with(cx, |shell, _| assert!(shell.panes.is_open(Pane::Browser)));
        let failed = result.is_err();
        call.reply.try_send(result).unwrap();
        cx.run_until_parked();
        shell.read_with(cx, |shell, _| {
            assert_eq!(shell.panes.is_open(Pane::Browser), failed)
        });
        if failed {
            browser.read_with(cx, |pane, _| {
                assert_eq!(pane.stop.error(), Some("stop failed"));
                assert_eq!(pane.tab().unwrap().tab_id, "last");
            });
        }
    }
}

fn toolbar_fixture(
    cx: &mut TestAppContext,
) -> (gpui::Entity<Browser>, &mut gpui::VisualTestContext) {
    toolbar_with(cx, |_| {})
}

// Mount the requested phase before the first paint. GPUI retains old selectors
// in its frame buffers, so a previously painted mark cannot prove absence.
pub(in crate::panes::browser) fn toolbar_with(
    cx: &mut TestAppContext,
    prepare: impl FnOnce(&mut Browser) + 'static,
) -> (gpui::Entity<Browser>, &mut gpui::VisualTestContext) {
    use gpui::{Context, Entity, IntoElement, Render, Window, px, size};

    struct Host(Entity<Browser>);
    impl Render for Host {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            self.0.clone()
        }
    }

    cx.update(harness_input::init);
    let (requests, _pending) = async_channel::bounded(8);
    let context = PaneContext {
        shell: WeakEntity::new_invalid(),
        service: Service::new(requests),
        session_id: "s".into(),
        session: Some(Arc::new(RwLock::new(local_session()))),
        section: None,
    };
    let (host, cx) = cx.add_window_view(|window, cx| {
        let pane = open(context, window, cx)
            .downcast::<Browser>()
            .ok()
            .unwrap();
        pane.update(cx, |browser, _| prepare(browser));
        Host(pane)
    });
    cx.simulate_resize(size(px(720.), px(480.)));
    cx.run_until_parked();
    let pane = host.read_with(cx, |host, _| host.0.clone());
    pane.update(cx, |browser, _| browser.reader = None);
    (pane, cx)
}

#[gpui::test]
fn browser_first_frame_wait_preserves_the_stage_without_a_second_loader(cx: &mut TestAppContext) {
    use super::super::Phase;
    use gpui::{px, size};

    let (pane, cx) = toolbar_with(cx, |browser| {
        browser.preview = None;
        browser.phase = Phase::Watching;
        browser.state = Some(BrowserState {
            session_id: "s".into(),
            running: true,
            tabs: vec![BrowserTab {
                tab_id: "a".into(),
                url: "https://example.test/".into(),
                ..Default::default()
            }],
            ..Default::default()
        });
    });
    cx.simulate_resize(size(px(880.), px(540.)));
    cx.run_until_parked();
    let stage = cx.debug_bounds("browser-await-frame").unwrap();
    let toolbar = cx.debug_bounds("browser-toolbar").unwrap();
    assert_eq!(stage.top(), toolbar.bottom());
    assert_eq!(stage.bottom(), px(540.));
    assert_eq!(stage.size.width, px(880.));
    assert!(cx.debug_bounds("pane-opening-mark").is_none());
    assert!(cx.debug_bounds("browser-page").is_none());
    assert!(cx.debug_bounds("browser-inspector").is_none());

    pane.update_in(cx, |browser, window, cx| {
        browser.receive(frame_packet("a", 880, 452), window, cx)
    });
    cx.run_until_parked();
    assert_eq!(cx.debug_bounds("browser-page"), Some(stage));
    assert!(cx.debug_bounds("pane-opening-mark").is_none());
}

#[gpui::test]
fn installation_keeps_the_missing_browser_card_through_unknown_and_known_totals(
    cx: &mut TestAppContext,
) {
    use super::super::{BrowserAvailability, InstallBrowserResponse, Phase};
    use gpui::{px, size};
    let (pane, cx) = toolbar_with(cx, |browser| {
        browser.preview = None;
        browser.phase = Phase::Unavailable(Some(BrowserAvailability {
            downloadable: true,
            download_version: "145".into(),
            ..Default::default()
        }));
    });
    cx.simulate_resize(size(px(880.), px(540.)));
    cx.run_until_parked();
    let mut card = cx.debug_bounds("browser-install-card").unwrap();
    assert!(cx.debug_bounds("browser-install-progress").is_none());
    assert!(cx.debug_bounds("pane-opening-mark").is_none());
    // A retained progress selector from a previous paint cannot follow a new width.
    for (downloaded_bytes, total_bytes, width) in [(0, 0, 880.), (1, 4, 840.), (4, 4, 800.)] {
        pane.update(cx, |browser, cx| {
            browser.phase = Phase::Installing(InstallBrowserResponse {
                downloaded_bytes,
                total_bytes,
                ..Default::default()
            });
            cx.notify();
        });
        card.size.width = px(width);
        cx.simulate_resize(size(px(width), px(540.)));
        cx.run_until_parked();
        let progress = cx.debug_bounds("browser-install-progress").unwrap();
        assert_eq!(cx.debug_bounds("browser-install-card"), Some(card));
        assert_eq!(progress.center().x, card.center().x);
        assert_eq!(progress.size.width, px(220.));
        assert!(progress.top() > card.center().y && progress.bottom() < card.bottom());
        assert!(cx.debug_bounds("pane-opening-mark").is_none());
    }
    pane.update(cx, |browser, cx| {
        browser.phase = Phase::Opening;
        cx.notify();
    });
    cx.run_until_parked();
    let mark = cx.debug_bounds("pane-opening-mark").unwrap();
    assert_eq!(mark.size, size(px(28.), px(19.)));
    assert!((mark.center().y - card.center().y).abs() <= px(0.5));
    assert_eq!(mark.center().x, card.center().x);
}

#[gpui::test]
fn failed_stop_suppresses_the_opening_mark_during_reconnect(cx: &mut TestAppContext) {
    use super::super::Phase;
    use harness_actions::{Command, Query};
    let (pane, cx) = toolbar_with(cx, |browser| {
        browser.preview = None;
        browser.phase = Phase::Watching;
        browser.state = Some(BrowserState {
            session_id: "s".into(),
            running: true,
            ..Default::default()
        });
    });
    let (sender, requests) = async_channel::bounded(1);
    pane.update(cx, |browser, cx| {
        browser.ctx.service = Service::new(sender);
        browser.stop(cx);
    });
    cx.run_until_parked();
    let Command::Query(Query::CloseBrowser(call)) = requests.try_recv().unwrap() else {
        panic!("expected a stop request")
    };
    call.reply.try_send(Err("stop failed".into())).unwrap();
    cx.run_until_parked();
    pane.update_in(cx, |browser, window, cx| {
        assert!(browser.begin_reconnect(window, cx));
    });
    cx.simulate_resize(gpui::size(gpui::px(640.), gpui::px(480.)));
    cx.run_until_parked();
    let toolbar = cx.debug_bounds("browser-toolbar").unwrap();
    let error = cx.debug_bounds("browser-error").unwrap();
    assert_eq!(error.top(), toolbar.bottom());
    assert_eq!(error.size.width, gpui::px(640.));
    assert!(cx.debug_bounds("browser-reconnect").is_none());
    assert!(cx.debug_bounds("pane-opening-mark").is_none());
}

#[gpui::test]
fn browser_notices_live_under_the_toolbar_and_retry_reopens_the_stage(cx: &mut TestAppContext) {
    use super::super::Phase;
    use gpui::{point, px, size};

    let (pane, cx) = toolbar_fixture(cx);
    cx.simulate_resize(size(px(320.), px(360.)));
    pane.update(cx, |browser, cx| {
        browser.preview = None;
        browser.phase = Phase::Reconnecting;
        cx.notify();
    });
    cx.run_until_parked();
    let toolbar = cx.debug_bounds("browser-toolbar").unwrap();
    let warning = cx.debug_bounds("browser-reconnect").unwrap();
    assert_eq!(warning.top(), toolbar.bottom());
    assert_eq!(warning.size.width, toolbar.size.width);
    let mark = cx.debug_bounds("pane-opening-mark").unwrap();
    assert!(mark.top() > warning.bottom());
    assert_eq!(mark.center().x, warning.center().x);
    assert!((mark.center().y * 2. - warning.bottom() - px(360.)).abs() <= px(1.));
    for (message, height) in [("Offline ".repeat(200), 180.), ("Offline".to_owned(), 35.)] {
        pane.update(cx, |browser, cx| {
            browser.phase = Phase::Failed(message);
            cx.notify();
        });
        cx.run_until_parked();
        let error = cx.debug_bounds("browser-error").unwrap();
        assert_eq!(error.top(), toolbar.bottom());
        assert_eq!(error.size.width, toolbar.size.width);
        assert!(error.size.height <= px(180.));
        assert!((error.size.height - px(height)).abs() <= px(1.));
    }
    let error = cx.debug_bounds("browser-error").unwrap();
    let (sender, _pending) = async_channel::bounded(1);
    pane.update(cx, |browser, _| browser.ctx.service = Service::new(sender));
    cx.simulate_click(
        point(error.right() - px(24.), error.center().y),
        Default::default(),
    );
    cx.run_until_parked();
    pane.read_with(cx, |browser, _| {
        assert!(matches!(browser.phase, Phase::Opening))
    });
}

#[gpui::test]
fn browser_stage_stays_aligned_across_the_compact_breakpoint_and_theme_changes(
    cx: &mut TestAppContext,
) {
    use super::super::Phase;
    use gpui::{px, size};
    use harness_ui::Theme;

    let (pane, cx) = toolbar_fixture(cx);
    let mode = Theme::mode();
    pane.update(cx, |browser, cx| {
        browser.preview = None;
        cx.notify();
    });
    for (width, theme) in [
        (319., "dark"),
        (320., "light"),
        (720., "dark"),
        (768., "light"),
        (1440., "dark"),
    ] {
        cx.update(|_, cx| Theme::apply(theme, cx));
        cx.simulate_resize(size(px(width), px(481.)));
        cx.run_until_parked();
        let toolbar = cx.debug_bounds("browser-toolbar").unwrap();
        let mark = cx.debug_bounds("pane-opening-mark").unwrap();
        assert_eq!(toolbar.top(), px(44.));
        assert_eq!(toolbar.size, size(px(width), px(44.)));
        let address = cx.debug_bounds("browser-address").unwrap();
        assert_eq!(address.left(), px(110.));
        assert_eq!(address.right(), px(width - 76.));
        assert_eq!(address.size.height, px(32.));
        assert_eq!(mark.size, size(px(28.), px(19.)));
        assert!((mark.center().x - toolbar.center().x).abs() <= px(0.5));
        assert!((mark.center().y * 2. - toolbar.bottom() - px(481.)).abs() <= px(1.));
    }
    pane.update(cx, |browser, cx| {
        browser.phase = Phase::Watching;
        browser.state = Some(BrowserState {
            session_id: "s".into(),
            running: true,
            last_recording: format!("/{}.gif", "long-path".repeat(80)),
            ..Default::default()
        });
        cx.notify();
    });
    for (width, theme, top) in [
        (319., "light", 80.),
        (320., "dark", 44.),
        (720., "light", 44.),
        (768., "dark", 44.),
        (1440., "light", 44.),
    ] {
        cx.update(|_, cx| Theme::apply(theme, cx));
        cx.simulate_resize(size(px(width), px(481.)));
        cx.run_until_parked();
        let toolbar = cx.debug_bounds("browser-toolbar").unwrap();
        let address = cx.debug_bounds("browser-address").unwrap();
        let saved = cx.debug_bounds("browser-record-saved").unwrap();
        let detail = cx.debug_bounds("empty-description").unwrap();
        assert_eq!(toolbar.top(), px(top));
        assert_eq!(toolbar.size, size(px(width), px(44.)));
        assert_eq!(address.left(), px(110.));
        assert_eq!(address.size, size(px(width - 186.), px(32.)));
        assert_eq!(saved.top(), toolbar.bottom());
        assert_eq!(saved.size, size(px(width), px(27.)));
        assert!(detail.top() > saved.bottom());
        assert!(detail.size.width <= px((width - 32.).min(384.)));
        assert!((detail.center().x - toolbar.center().x).abs() <= px(0.5));
    }
    cx.update(|_, cx| Theme::apply(mode, cx));
}

#[gpui::test]
fn narrow_browser_strip_keeps_both_ends_of_a_long_selected_tab_reachable(cx: &mut TestAppContext) {
    use super::super::Phase;
    use gpui::{ScrollDelta, ScrollWheelEvent, point, px, size};

    let (pane, cx) = toolbar_fixture(cx);
    cx.simulate_resize(size(px(768.), px(481.)));
    pane.update(cx, |browser, cx| {
        browser.preview = None;
        browser.phase = Phase::Watching;
        browser.state = Some(BrowserState {
            session_id: "s".into(),
            running: true,
            active_tab_id: "long".into(),
            tabs: vec![BrowserTab {
                tab_id: "long".into(),
                title: "Long page title ".repeat(32),
                url: "https://example.org".into(),
                console_errors: 12,
                ..Default::default()
            }],
            ..Default::default()
        });
        cx.notify();
    });
    cx.run_until_parked();
    let tab = "menu-trigger-browser-menu-long";
    let wide = cx.debug_bounds(tab).unwrap();
    assert_eq!(wide.size.width, px(208.));
    assert_eq!(wide.left(), px(0.));
    assert_eq!(
        wide.right(),
        cx.debug_bounds("workspace-new").unwrap().left()
    );

    cx.simulate_resize(size(px(320.), px(481.)));
    cx.run_until_parked();
    let add = cx.debug_bounds("workspace-new").unwrap();
    let toolbar = cx.debug_bounds("browser-toolbar").unwrap();
    assert_eq!(add.left(), px(184.));
    assert_eq!(add.size.width, px(36.));
    assert_eq!(toolbar.top(), px(44.));
    let clipped = cx.debug_bounds(tab).unwrap();
    assert_eq!(clipped.left(), px(-24.));
    assert_eq!(clipped.right(), add.left());

    for (delta, left) in [(24., 0.), (-24., -24.)] {
        cx.simulate_event(ScrollWheelEvent {
            position: point(px(92.), add.center().y),
            delta: ScrollDelta::Pixels(point(px(delta), px(0.))),
            ..Default::default()
        });
        cx.run_until_parked();
        pane.update(cx, |_, cx| cx.notify());
        cx.run_until_parked();
        assert_eq!(cx.debug_bounds(tab).unwrap().left(), px(left));
        assert_eq!(cx.debug_bounds("workspace-new"), Some(add));
        assert_eq!(cx.debug_bounds("browser-toolbar"), Some(toolbar));
    }

    cx.simulate_resize(size(px(1440.), px(481.)));
    cx.run_until_parked();
    assert_eq!(cx.debug_bounds(tab), Some(wide));
}

#[gpui::test]
fn toolbar_reserves_the_address_without_accepting_input_before_startup(cx: &mut TestAppContext) {
    use gpui::{Focusable, px};

    let (pane, cx) = toolbar_fixture(cx);
    let toolbar = cx.debug_bounds("browser-toolbar").unwrap();
    let address = cx.debug_bounds("browser-address").unwrap();
    assert_eq!(toolbar.size.height, px(44.));
    assert_eq!(address.size.height, px(32.));
    assert_eq!(address.left() - toolbar.left(), px(8. + 3. * 34.));
    assert_eq!(toolbar.right() - address.right(), px(8. + 2. * 34.));
    assert!(cx.debug_bounds("workspace-new").is_none());
    cx.simulate_click(address.center(), Default::default());
    cx.run_until_parked();
    cx.update(|window, cx| {
        assert!(
            !pane
                .read(cx)
                .address
                .read(cx)
                .focus_handle(cx)
                .is_focused(window)
        );
        pane.update(cx, |browser, cx| {
            browser.state = Some(BrowserState {
                session_id: "s".into(),
                running: true,
                ..Default::default()
            });
            cx.notify();
        });
    });
    cx.run_until_parked();
    assert!(cx.debug_bounds("workspace-new").is_some());
    assert_eq!(cx.debug_bounds("browser-address"), Some(address));
    cx.simulate_click(address.center(), Default::default());
    cx.run_until_parked();
    cx.update(|window, cx| {
        assert!(
            pane.read(cx)
                .address
                .read(cx)
                .focus_handle(cx)
                .is_focused(window)
        );
    });
}

#[gpui::test]
fn recording_failure_does_not_consume_a_pending_key_release(cx: &mut TestAppContext) {
    use gpui::{KeyUpEvent, Keystroke};
    use harness_actions::{Command, Query};

    let (pane, cx, commands) = docked_browser(cx, 2);
    let (send, requests) = async_channel::bounded(4);
    pane.update(cx, |browser, cx| {
        browser.preview = None;
        browser.ctx.service = Service::new(send);
        browser.state.as_mut().unwrap().recording = true;
        cx.notify();
    });
    cx.run_until_parked();
    let page = cx.debug_bounds("browser-page").unwrap();
    cx.simulate_click(page.center(), Default::default());
    assert_eq!(drag_events(&commands).len(), 2);
    cx.simulate_keystrokes("a");
    pane.update(cx, |browser, cx| {
        assert_eq!(browser.held_keys(), 1);
        browser.record(cx);
    });
    cx.run_until_parked();
    let Command::Query(Query::RecordBrowser(call)) = requests.try_recv().unwrap() else {
        panic!("expected a recording request")
    };
    assert!(!call.request.on);
    assert!(pane.read_with(cx, |browser, _| browser.recording_target().is_none()));
    call.reply.try_send(Err("offline".into())).unwrap();
    cx.run_until_parked();
    pane.read_with(cx, |browser, _| {
        assert!(browser.recording.error().is_some());
        assert_eq!(browser.recording_target(), Some(false));
    });
    assert!(cx.debug_bounds("browser-record-saved").is_none());
    cx.simulate_event(KeyUpEvent {
        keystroke: Keystroke::parse("a").unwrap(),
    });
    assert_eq!(pane.read_with(cx, |browser, _| browser.held_keys()), 0);
    for event in ["down", "up"] {
        let Frame::Text(text) = commands.try_recv().unwrap() else {
            panic!("expected a key command")
        };
        let command: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(command["type"], "key");
        assert_eq!(command["event"], event);
        assert_eq!(command["code"], "KeyA");
    }
    assert!(commands.is_empty());
}

#[gpui::test]
fn recording_keeps_page_input_live_and_only_shows_the_published_path(cx: &mut TestAppContext) {
    use gpui::{point, px};
    use harness_actions::{Command, Query};
    use harness_wire::harness::agent::v1::RecordBrowserResponse;

    let (pane, cx) = toolbar_fixture(cx);
    let (commands, requests) = async_channel::bounded(4);
    let (input, sent) = async_channel::bounded(4);
    pane.update(cx, |browser, cx| {
        browser.preview = None;
        browser.ctx.service = Service::new(commands);
        browser.input = Some(input);
        browser.state = Some(BrowserState {
            session_id: "s".into(),
            running: true,
            ..Default::default()
        });
        cx.notify();
    });
    cx.run_until_parked();
    let address = cx.debug_bounds("browser-address").unwrap();
    let record = point(address.right() + px(4. + 15.), address.center().y);
    let path = format!("{}.gif", "long-name".repeat(32));
    for on in [true, false] {
        cx.simulate_click(record, Default::default());
        cx.run_until_parked();
        let Command::Query(Query::RecordBrowser(call)) = requests.try_recv().unwrap() else {
            panic!("expected a recording request");
        };
        assert_eq!(call.request.session_id, "s");
        assert_eq!(call.request.on, on);
        cx.simulate_click(record, Default::default());
        cx.run_until_parked();
        assert!(requests.is_empty());
        pane.update(cx, |browser, cx| {
            browser.record(cx);
            assert!(browser.send(json!({"type":"reload"}), cx));
        });
        cx.run_until_parked();
        assert!(requests.is_empty());
        assert!(matches!(sent.try_recv(), Ok(Frame::Text(_))));
        call.reply
            .try_send(Ok(RecordBrowserResponse {
                path: if on { String::new() } else { path.clone() },
                ..Default::default()
            }))
            .unwrap();
        cx.run_until_parked();
        assert!(cx.debug_bounds("browser-record-saved").is_none());
        // The socket owns the displayed state, including the final path after encoding.
        pane.update(cx, |browser, cx| {
            let state = browser.state.as_mut().unwrap();
            state.recording = on;
            state.last_recording = path.clone();
            cx.notify();
        });
        cx.run_until_parked();
        if on {
            assert!(cx.debug_bounds("browser-record-saved").is_none());
        }
    }
    let toolbar = cx.debug_bounds("browser-toolbar").unwrap();
    let saved = cx.debug_bounds("browser-record-saved").unwrap();
    assert_eq!(saved.top(), toolbar.bottom());
    assert_eq!(saved.size.width, toolbar.size.width);
    assert_eq!(saved.size.height, px(27.));
}

#[gpui::test]
fn editing_follows_the_visible_tab_even_when_the_snapshot_omits_the_active_id(
    cx: &mut TestAppContext,
) {
    use gpui::EntityInputHandler;
    use harness_input::Edit;
    let (pane, cx) = toolbar_fixture(cx);
    let address = pane.read_with(cx, |browser, _| browser.address.clone());
    let snapshot = |id: &str, url: &str, active: &str| BrowserState {
        session_id: "s".into(),
        active_tab_id: active.into(),
        running: true,
        tabs: vec![BrowserTab {
            tab_id: id.into(),
            url: url.into(),
            ..Default::default()
        }],
        ..Default::default()
    };
    pane.update_in(cx, |browser, window, cx| {
        browser.accept(snapshot("a", "https://example.org", "a"), window, cx);
    });
    cx.run_until_parked();
    let field = cx.debug_bounds("browser-address").unwrap();
    cx.simulate_click(field.center(), Default::default());
    cx.dispatch_action(Edit::SelectAll);
    address.update_in(cx, |input, window, cx| {
        input.replace_text_in_range(None, "поиск", window, cx);
    });
    cx.run_until_parked();
    cx.dispatch_action(Edit::SelectAll);
    pane.update_in(cx, |browser, window, cx| {
        browser.accept(
            snapshot("a", "https://example.org/redirect", ""),
            window,
            cx,
        );
    });
    address.read_with(cx, |input, _| {
        assert_eq!(input.value(), "поиск");
        assert_eq!(input.selection(), 0.."поиск".len());
    });
    pane.update_in(cx, |browser, window, cx| {
        browser.accept(snapshot("b", "about:blank", ""), window, cx);
    });
    address.read_with(cx, |input, _| assert!(input.value().is_empty()));
}

#[gpui::test]
fn recording_retry_reopens_the_browser_and_socket_loss_cancels_a_pending_save(
    cx: &mut TestAppContext,
) {
    use super::super::Phase;
    use gpui::{point, px};
    use harness_actions::{Command, Query, socket::Socket};
    use harness_wire::harness::agent::v1::{
        BrowserAvailability, GetBrowserAvailabilityResponse, OpenBrowserResponse,
    };

    let (pane, cx) = toolbar_fixture(cx);
    let (send, requests) = async_channel::bounded(4);
    let state = || BrowserState {
        session_id: "s".into(),
        running: true,
        recording: true,
        ..Default::default()
    };
    pane.update(cx, |browser, cx| {
        browser.preview = None;
        browser.ctx.service = Service::new(send);
        browser.phase = Phase::Watching;
        browser.state = Some(state());
        browser.record(cx);
    });
    cx.run_until_parked();
    let Command::Query(Query::RecordBrowser(save)) = requests.try_recv().unwrap() else {
        panic!("expected to stop recording")
    };
    assert!(!save.request.on);
    save.reply.try_send(Err("could not save".into())).unwrap();
    cx.run_until_parked();
    let error = cx.debug_bounds("browser-error").unwrap();
    assert!(cx.debug_bounds("browser-record-saved").is_none());
    cx.simulate_click(
        point(error.right() - px(24.), error.center().y),
        Default::default(),
    );
    cx.run_until_parked();
    pane.update(cx, |browser, cx| assert!(browser.status_bar(cx).is_none()));
    let Command::Query(Query::GetBrowserAvailability(check)) = requests.try_recv().unwrap() else {
        panic!("retry must open the browser without replaying the recording command")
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
    let Command::Query(Query::OpenSessionBrowser(open)) = requests.try_recv().unwrap() else {
        panic!("expected browser open")
    };
    open.reply
        .try_send(Ok(Some(OpenBrowserResponse {
            state: Some(state()),
            ticket: "once".into(),
        })))
        .unwrap();
    cx.run_until_parked();
    let Command::Socket(socket) = requests.try_recv().unwrap() else {
        panic!("expected browser socket")
    };
    let (input, _commands) = async_channel::bounded(4);
    let (out, output) = async_channel::bounded(4);
    assert!(socket.reply.try_send(Ok(Socket { input, output })).is_ok());
    cx.run_until_parked();
    pane.update(cx, |browser, cx| browser.record(cx));
    cx.run_until_parked();
    let Command::Query(Query::RecordBrowser(pending)) = requests.try_recv().unwrap() else {
        panic!("expected another recording request")
    };
    drop(out);
    cx.run_until_parked();
    assert!(pending.reply.is_closed());
    assert!(cx.debug_bounds("browser-reconnect").is_some());
    pane.read_with(cx, |browser, _| {
        assert!(matches!(browser.phase, Phase::Reconnecting));
        assert!(browser.state.is_none());
        assert!(!browser.recording.loading());
        assert!(browser.recording.error().is_none());
    });
}

#[gpui::test]
fn docked_fit_uses_the_remaining_css_stage_with_retina_scale(cx: &mut TestAppContext) {
    use gpui::{px, size};
    use std::time::Duration;

    let (pane, cx, commands) = docked_browser(cx, 16);
    assert_eq!(cx.update(|window, _| window.scale_factor()), 2.);
    pane.update(cx, |browser, cx| {
        browser.viewport_bar = true;
        browser.state.as_mut().unwrap().last_recording = "recording.gif".into();
        cx.notify();
    });
    // Header, toolbar, saved recording and viewport controls consume 145pt.
    // Only the stacked strip below 320pt adds another 36pt.
    for (width, height, stage_top, fit_width, fit_height) in [
        (319., 481., 181., 320, 300),
        (320., 481., 145., 320, 336),
        (320., 360., 145., 320, 240),
        (720., 480., 145., 720, 335),
        (768., 511., 145., 768, 366),
        (1440., 900., 145., 1440, 755),
    ] {
        cx.simulate_resize(size(px(width), px(height)));
        cx.run_until_parked();
        let toolbar = cx.debug_bounds("browser-toolbar").unwrap();
        let saved = cx.debug_bounds("browser-record-saved").unwrap();
        let bar = cx.debug_bounds("browser-viewport-bar").unwrap();
        assert_eq!(toolbar.top(), px(if width < 320. { 80. } else { 44. }));
        assert_eq!(saved.top(), toolbar.bottom());
        assert_eq!(bar.top(), saved.bottom());
        assert_eq!(bar.bottom(), px(stage_top));
        let inspector = cx.debug_bounds("browser-inspector").unwrap();
        let page = cx.debug_bounds("browser-page").unwrap();
        assert_eq!(inspector.top(), bar.bottom());
        assert_eq!(page.top(), inspector.top());
        assert_eq!(page.bottom(), inspector.bottom());
        assert!((page.right() - inspector.center().x).abs() <= px(0.5));
        assert!(inspector.bottom() <= px(height));
        cx.background_executor
            .advance_clock(Duration::from_millis(90));
        cx.run_until_parked();
        let Frame::Text(frame) = commands.try_recv().expect("Fit request") else {
            panic!("expected a viewport command")
        };
        assert_eq!(
            serde_json::from_str::<Value>(&frame).unwrap(),
            json!({"type":"viewport","preset":"custom","width":fit_width,"height":fit_height,"scale":2.0})
        );
        assert!(commands.is_empty());
    }

    // Attaching Chrome removes the dock. The same split must letterbox the existing
    // 400×500 CSS page instead of asking Chrome to emulate a different viewport.
    cx.update(|window, cx| {
        pane.update(cx, |browser, cx| {
            browser.state.as_mut().unwrap().real_chrome = true;
            browser.dock(&Value::Null, window, cx);
            cx.notify();
        });
    });
    for (width, expected_width, expected_height) in [
        (319., 319., 398.75),
        (320., 320., 400.),
        (1440., 400., 500.),
    ] {
        cx.simulate_resize(size(px(width), px(900.)));
        cx.run_until_parked();
        let toolbar = cx.debug_bounds("browser-toolbar").unwrap();
        let page = cx.debug_bounds("browser-page").unwrap();
        assert_eq!(toolbar.top(), px(if width < 320. { 80. } else { 44. }));
        assert!((page.center().x - toolbar.center().x).abs() <= px(0.5));
        assert!((page.size.width - px(expected_width)).abs() <= px(0.5));
        assert!((page.size.height - px(expected_height)).abs() <= px(0.5));
        cx.background_executor
            .advance_clock(Duration::from_millis(100));
        cx.run_until_parked();
        assert!(commands.is_empty());
    }
}

#[gpui::test]
fn compact_browser_chrome_ends_at_the_tauri_viewport_boundary(cx: &mut TestAppContext) {
    use gpui::{point, px, size};

    let (pane, cx) = toolbar_fixture(cx);
    cx.simulate_resize(size(px(256.), px(481.)));
    pane.update(cx, |browser, cx| {
        browser.preview = None;
        browser.phase = super::super::Phase::Watching;
        browser.state = Some(BrowserState {
            session_id: "s".into(),
            running: true,
            active_tab_id: "page".into(),
            tabs: vec![BrowserTab {
                tab_id: "page".into(),
                ..Default::default()
            }],
            ..Default::default()
        });
        cx.notify();
    });
    cx.run_until_parked();
    let strip = cx.debug_bounds("workspace-new").unwrap();
    let toolbar = cx.debug_bounds("browser-toolbar").unwrap();
    assert_eq!((strip.top(), strip.bottom()), (px(44.), px(79.)));
    assert_eq!((toolbar.top(), toolbar.bottom()), (px(80.), px(124.)));
    let phone = point(toolbar.right() - px(23.), toolbar.center().y);
    cx.simulate_click(phone, Default::default());
    cx.run_until_parked();
    let bar = cx.debug_bounds("browser-viewport-bar").unwrap();
    assert_eq!(bar.top(), toolbar.bottom());
    assert_eq!(bar.bottom(), px(154.));
    let packet = frame_packet("page", 390, 844);
    cx.update(|window, cx| pane.update(cx, |browser, cx| browser.receive(packet, window, cx)));
    cx.run_until_parked();
    assert!(cx.debug_bounds("viewport-size-390x844").is_some());
    assert_eq!(cx.debug_bounds("browser-viewport-bar"), Some(bar));
}

#[gpui::test]
fn viewport_row_tracks_the_painted_page_and_sends_presets(cx: &mut TestAppContext) {
    use super::Preset;
    use gpui::{point, px};

    let (pane, cx) = toolbar_fixture(cx);
    let (sender, commands) = async_channel::bounded(4);
    pane.update(cx, |browser, cx| {
        browser.input = Some(sender);
        browser.state = Some(BrowserState {
            session_id: "s".into(),
            running: true,
            active_tab_id: "page".into(),
            tabs: vec![BrowserTab {
                tab_id: "page".into(),
                ..Default::default()
            }],
            ..Default::default()
        });
        cx.notify();
    });
    cx.run_until_parked();
    let toolbar = cx.debug_bounds("browser-toolbar").unwrap();
    let phone = point(toolbar.right() - px(8. + 15.), toolbar.center().y);
    assert!(cx.debug_bounds("browser-viewport-bar").is_none());
    cx.simulate_click(phone, Default::default());
    cx.run_until_parked();
    let bar = cx.debug_bounds("browser-viewport-bar").unwrap();
    assert!(bar.top() >= toolbar.bottom());
    assert!(cx.debug_bounds("menu-panel").is_none());
    assert!(cx.debug_bounds("viewport-size-390x844").is_none());
    for (id, preset) in [("viewport-tablet", "tablet"), ("viewport-phone", "mobile")] {
        let target = cx.debug_bounds(id).unwrap();
        cx.simulate_click(target.center(), Default::default());
        cx.run_until_parked();
        let Frame::Text(command) = commands.try_recv().unwrap() else {
            panic!("expected viewport command")
        };
        assert_eq!(
            serde_json::from_str::<Value>(&command).unwrap(),
            json!({"type":"viewport", "preset": preset})
        );
    }
    // The stream can downsample its bitmap independently of the page CSS dimensions.
    let packet = frame_packet("page", 390, 844);
    cx.update(|window, cx| pane.update(cx, |browser, cx| browser.receive(packet, window, cx)));
    cx.run_until_parked();
    let size = cx.debug_bounds("viewport-size-390x844").unwrap();
    assert!(size.left() > cx.debug_bounds("viewport-phone").unwrap().right());
    let fit = cx.debug_bounds("viewport-fit").unwrap();
    cx.simulate_click(fit.center(), Default::default());
    cx.run_until_parked();
    cx.simulate_click(phone, Default::default());
    cx.run_until_parked();
    pane.read_with(cx, |browser, _| {
        assert!(!browser.viewport_bar);
        assert_eq!(browser.viewport.preset(), Preset::Custom);
    });
}

// Compare the cost of invalidating the whole mounted browser with a frame replacement.
// Keep PNG decode deliberately tiny to isolate tab construction. No network or GPU timing.
#[gpui::test(seed = 14)]
#[ignore = "release-only browser redraw measurement"]
fn browser_framebench_mounted_tabs(cx: &mut TestAppContext) {
    use std::time::Instant;

    const SAMPLES: usize = 60;
    let (pane, cx) = toolbar_fixture(cx);
    for count in [1, 16, 64] {
        let state = BrowserState {
            session_id: "s".into(),
            active_tab_id: format!("tab-{count}"),
            running: true,
            real_chrome: true,
            tabs: (1..=count)
                .map(|id| BrowserTab {
                    tab_id: format!("tab-{id}"),
                    title: format!("Static tab {id}"),
                    url: format!("https://example.org/{id}"),
                    ..Default::default()
                })
                .collect(),
            ..Default::default()
        };
        let active = state.active_tab_id.clone();
        cx.update(|window, cx| {
            pane.update(cx, |browser, cx| {
                browser.phase = super::super::Phase::Watching;
                browser.accept(state, window, cx);
                browser.receive(frame_packet(&active, 720, 320), window, cx);
            });
        });
        cx.run_until_parked();
        let toolbar = cx.debug_bounds("browser-toolbar").unwrap();
        for live in [false, true] {
            let mut times = Vec::with_capacity(SAMPLES);
            let committed = std::rc::Rc::new(std::cell::Cell::new(0));
            pane.update(cx, |browser, _| {
                let committed = committed.clone();
                browser.surface.probe = Some(super::super::surface::stream::Probe {
                    offered: 0,
                    displaced: 0,
                    commit: Box::new(move |_| committed.set(committed.get() + 1)),
                });
            });
            for _ in 0..SAMPLES {
                let packet = live.then(|| frame_packet(&active, 720, 320));
                let start = Instant::now();
                cx.update(|window, cx| {
                    pane.update(cx, |browser, cx| match packet {
                        Some(packet) => browser.receive(packet, window, cx),
                        None => cx.notify(),
                    });
                });
                cx.run_until_parked();
                times.push(start.elapsed());
            }
            assert_eq!(committed.get(), if live { SAMPLES } else { 0 });
            assert_eq!(cx.debug_bounds("browser-toolbar"), Some(toolbar));
            times.sort_unstable();
            let us = |p: usize| times[(SAMPLES * p).div_ceil(100) - 1].as_micros();
            println!(
                "browser_framebench_mounted_tabs tabs={count} live={live} samples={SAMPLES} drain_p50_us={} drain_p95_us={} worst_us={}",
                us(50),
                us(95),
                us(100)
            );
        }
    }
}

fn frame_packet(tab: &str, width: u32, height: u32) -> super::super::surface::stream::Packet {
    use super::super::surface::{fixtures::encoded, stream::Packet};
    Packet::parse(encoded(tab, width, height)).unwrap()
}

pub(in crate::panes::browser) fn docked_browser(
    cx: &mut TestAppContext,
    capacity: usize,
) -> (
    gpui::Entity<Browser>,
    &mut gpui::VisualTestContext,
    async_channel::Receiver<Frame>,
) {
    let (pane, cx) = toolbar_fixture(cx);
    let (input, commands) = async_channel::bounded(capacity);
    cx.update(|window, cx| pane.update(cx, |browser, cx| {
        // A failed preview poll must not change the fixture's measured stage.
        browser.preview = None;
        browser.input = Some(input);
        browser.phase = super::super::Phase::Watching;
        browser.state = Some(BrowserState {
            session_id: "s".into(),
            active_tab_id: "page".into(),
            running: true,
            tabs: vec![BrowserTab { tab_id: "page".into(), url:"https://example.org".into(), ..Default::default() }],
            ..Default::default()
        });
        browser.dock(&json!({"id":"tools","x":0,"y":0,"width":400,"height":500,"outerWidth":800,"outerHeight":500}), window, cx);
        browser.receive(frame_packet("tools",800,500), window, cx);
        browser.receive(frame_packet("page",400,500), window, cx);
        cx.notify();
    }));
    cx.run_until_parked();
    // Fit may already have requested an initial resize before input begins.
    while let Ok(command) = commands.try_recv() {
        let Frame::Text(text) = command else {
            panic!("expected viewport")
        };
        assert_eq!(
            serde_json::from_str::<Value>(&text).unwrap()["type"],
            "viewport"
        );
    }
    (pane, cx, commands)
}

#[gpui::test]
fn same_size_jpegs_reach_the_painted_image_with_two_tabs(cx: &mut TestAppContext) {
    use super::super::surface::{
        fixtures::envelope,
        stream::{Packet, Probe},
    };
    use gpui::{px, size};
    use image::{Rgb, RgbImage, codecs::jpeg::JpegEncoder};
    use std::{cell::Cell, rc::Rc};

    let (pane, cx, _commands) = docked_browser(cx, 16);
    cx.simulate_resize(size(px(600.), px(480.)));
    let committed = Rc::new(Cell::new(None));
    pane.update_in(cx, |browser, window, cx| {
        browser.dock(&Value::Null, window, cx);
        browser.state.as_mut().unwrap().tabs.push(BrowserTab {
            tab_id: "other".into(),
            url: "https://example.org/other".into(),
            ..Default::default()
        });
        let received = committed.clone();
        browser.surface.probe = Some(Probe {
            offered: 0,
            displaced: 0,
            commit: Box::new(move |image| {
                received.set(Some((image.id.0, image.as_bytes(0).unwrap()[0])))
            }),
        });
        cx.notify();
    });
    cx.run_until_parked();
    let page = cx.debug_bounds("browser-page").unwrap();
    let mut previous = None;
    for tone in [16u8, 128, 240] {
        let mut jpeg = Vec::new();
        JpegEncoder::new_with_quality(&mut jpeg, 95)
            .encode_image(&RgbImage::from_pixel(600, 392, Rgb([tone; 3])))
            .unwrap();
        let packet = Packet::parse(envelope("page", 600, 392, "image/jpeg", &jpeg)).unwrap();
        // No resize, explicit redraw or user event may mask a missed stage invalidation.
        pane.update_in(cx, |browser, window, cx| {
            browser.receive(packet, window, cx)
        });
        cx.run_until_parked();
        let (id, pixel) = committed.take().expect("frame decoded");
        assert!(pixel.abs_diff(tone) <= 1);
        assert_ne!(previous, Some(id));
        previous = Some(id);
        // GPUI's test API requires static selectors. Each of the three fresh IDs
        // is registered by the image element's paint pass, not by surface replacement.
        let selector = format!("surface-image-{id}").leak();
        assert_eq!(cx.debug_bounds(selector), Some(page));
    }
}

#[gpui::test]
fn steady_page_and_inspector_frames_only_invalidate_the_stage(cx: &mut TestAppContext) {
    use std::{cell::Cell, rc::Rc};
    let (pane, cx, _commands) = docked_browser(cx, 16);
    let stage = pane.read_with(cx, |browser, _| browser.stage.clone());
    let paints = Rc::new(Cell::new(0));
    let redraws = Rc::new(Cell::new(0));
    let _watches = cx.update(|_, cx| {
        let frames = paints.clone();
        let controls = redraws.clone();
        (
            cx.observe(&stage, move |_, _| frames.set(frames.get() + 1)),
            cx.observe(&pane, move |_, _| controls.set(controls.get() + 1)),
        )
    });
    for (id, width) in [("page", 400), ("tools", 800)] {
        pane.update_in(cx, |browser, window, cx| {
            browser.receive(frame_packet(id, width, 500), window, cx);
        });
        cx.run_until_parked();
    }
    assert_eq!(paints.get(), 2);
    assert_eq!(redraws.get(), 0);
    for (id, keyword) in [
        ("page", "context-menu"),
        ("tools", "col-resize"),
        ("page", "text"),
        ("page", "text"),
        ("stale", "pointer"),
        ("", "pointer"),
    ] {
        pane.update(cx, |browser, cx| browser.update_cursor(id, keyword, cx));
        cx.run_until_parked();
    }
    assert_eq!(paints.get(), 5);
    assert_eq!(redraws.get(), 0);
    pane.read_with(cx, |browser, _| {
        assert_eq!(browser.surface.cursor_style(), gpui::CursorStyle::IBeam);
        assert_eq!(
            browser.inspector.as_ref().unwrap().surface.cursor_style(),
            gpui::CursorStyle::ResizeColumn
        );
    });
    pane.update_in(cx, |browser, window, cx| {
        browser.receive(frame_packet("page", 480, 500), window, cx);
    });
    cx.run_until_parked();
    assert_eq!(redraws.get(), 1);
    assert_eq!(
        pane.read_with(cx, |browser, _| browser.surface.dimensions()),
        Some(gpui::size(480., 500.))
    );
}

#[gpui::test]
fn clear_confirmation_blocks_inspector_shortcuts_without_discarding_dock_updates(
    cx: &mut TestAppContext,
) {
    let (pane, cx, commands) = docked_browser(cx, 16);
    cx.update(|window, cx| {
        pane.update(cx, |browser, cx| {
            let original = browser.inspector.as_ref().unwrap().focus.clone();
            browser.confirmation = Some(harness_input::Confirmation::new(
                "Browser".into(),
                window,
                cx,
            ));
            assert!(!browser.can_inspect());
            browser.inspect(window, cx);
            // Chrome can publish new dock geometry while the confirmation owns focus.
            let changed = json!({
                "id": "tools", "x": 0, "y": 0, "width": 600, "height": 500,
                "outerWidth": 800, "outerHeight": 500
            });
            browser.dock(&changed, window, cx);
            browser.confirmation = None;
            let inspector = browser.inspector.as_ref().expect("existing dock");
            assert_eq!(inspector.focus, original);
            assert_eq!(inspector.slot.size.width, 0.75);
            assert_eq!(inspector.surface.dimensions(), Some(gpui::size(800., 500.)));
            assert!(browser.can_inspect());
            browser.dock(&Value::Null, window, cx);
            assert!(browser.inspector.is_none());
        });
    });
    assert!(
        !std::iter::from_fn(|| commands.try_recv().ok()).any(|frame| match frame {
            Frame::Text(text) =>
                serde_json::from_str::<Value>(&text).unwrap()["type"] == "devTools",
            _ => false,
        })
    );
}

#[gpui::test]
fn wheel_targets_the_hovered_surface_without_moving_keyboard_focus(cx: &mut TestAppContext) {
    use gpui::{Focusable, Modifiers, ScrollDelta, ScrollWheelEvent, point};
    let (pane, cx, commands) = docked_browser(cx, 8);
    let address = cx.debug_bounds("browser-address").unwrap();
    cx.simulate_click(address.center(), Default::default());
    let page = cx.debug_bounds("browser-page").unwrap();
    let inspector = cx.debug_bounds("browser-inspector").unwrap();
    let tools = point(
        inspector.center().x + inspector.size.width * 0.25,
        inspector.center().y,
    );

    cx.simulate_event(ScrollWheelEvent {
        position: tools,
        delta: ScrollDelta::Lines(point(-1.5, 0.)),
        modifiers: Modifiers {
            shift: true,
            ..Default::default()
        },
        ..Default::default()
    });
    let horizontal = next_wheel(&commands);
    assert_eq!(horizontal["tab"], "tools");
    assert_eq!(horizontal["deltaX"], 24.);
    assert_eq!(horizontal["deltaY"], 0.);
    assert_eq!(horizontal["modifiers"], 8);
    assert!((horizontal["x"].as_f64().unwrap() - 600.).abs() < 1.);
    assert!((horizontal["y"].as_f64().unwrap() - 250.).abs() < 1.);

    cx.simulate_event(ScrollWheelEvent {
        position: page.center(),
        delta: ScrollDelta::Lines(point(0., 2.)),
        modifiers: Modifiers {
            control: true,
            ..Default::default()
        },
        ..Default::default()
    });
    let vertical = next_wheel(&commands);
    assert!(vertical.get("tab").is_none());
    assert_eq!(vertical["deltaX"], 0.);
    assert_eq!(vertical["deltaY"], -32.);
    assert_eq!(vertical["modifiers"], 2);
    assert!((vertical["x"].as_f64().unwrap() - 200.).abs() < 1.);
    assert!((vertical["y"].as_f64().unwrap() - 250.).abs() < 1.);
    cx.update(|window, cx| {
        assert!(
            pane.read(cx)
                .address
                .read(cx)
                .focus_handle(cx)
                .is_focused(window)
        );
    });
    // A wheel over the toolbar must not leak into the last remote target.
    cx.simulate_event(ScrollWheelEvent {
        position: address.center(),
        delta: ScrollDelta::Lines(point(0., 1.)),
        ..Default::default()
    });
    assert!(commands.is_empty());
}

#[gpui::test]
fn fit_debounces_splitters_but_applies_the_latest_device_size_immediately(cx: &mut TestAppContext) {
    use super::Preset;
    use gpui::{px, size};
    use std::time::Duration;

    let (pane, cx, commands) = docked_browser(cx, 16);
    cx.background_executor
        .advance_clock(Duration::from_millis(89));
    cx.run_until_parked();
    assert!(commands.is_empty());
    cx.simulate_resize(size(px(760.), px(500.)));
    cx.run_until_parked();
    cx.background_executor
        .advance_clock(Duration::from_millis(89));
    cx.run_until_parked();
    assert!(commands.is_empty());
    cx.background_executor
        .advance_clock(Duration::from_millis(1));
    cx.run_until_parked();
    let next = || {
        let Frame::Text(text) = commands.try_recv().expect("expected viewport update") else {
            panic!("unexpected binary command")
        };
        serde_json::from_str::<Value>(&text).unwrap()
    };
    let resize = next();
    assert_eq!(resize["type"], "viewport");
    assert_eq!(resize["preset"], "custom");
    assert_eq!(resize["width"], 760);
    assert_eq!(resize["height"], 412);
    assert!(commands.is_empty());

    cx.simulate_resize(size(px(780.), px(500.)));
    cx.run_until_parked();
    pane.update(cx, |browser, cx| browser.pick_viewport(Preset::Mobile, cx));
    assert_eq!(next()["preset"], "mobile");
    cx.simulate_resize(size(px(800.), px(540.)));
    cx.run_until_parked();
    cx.background_executor
        .advance_clock(Duration::from_millis(100));
    cx.run_until_parked();
    assert!(commands.is_empty());
    pane.update(cx, |browser, cx| browser.pick_viewport(Preset::Custom, cx));
    let fit = next();
    assert_eq!(fit["preset"], "custom");
    assert_eq!(fit["width"], 800);
    assert_eq!(fit["height"], 452);
    cx.background_executor
        .advance_clock(Duration::from_millis(100));
    cx.run_until_parked();
    assert!(commands.is_empty());
}

#[gpui::test]
fn fit_corrects_the_visible_fallback_tab_once_after_resize(cx: &mut TestAppContext) {
    use gpui::{px, size};
    use std::time::Duration;

    let (pane, cx, commands) = docked_browser(cx, 8);
    cx.update(|window, cx| {
        pane.update(cx, |browser, cx| {
            browser.dock(&Value::Null, window, cx);
            browser.state.as_mut().unwrap().active_tab_id.clear();
            cx.notify();
        })
    });
    cx.simulate_resize(size(px(768.), px(500.)));
    cx.run_until_parked();
    let stale = size(400., 500.);
    pane.update(cx, |browser, cx| browser.check_frame("page", stale, cx));
    assert!(commands.is_empty());
    cx.background_executor
        .advance_clock(Duration::from_millis(90));
    cx.run_until_parked();
    let next = || {
        let Frame::Text(command) = commands.try_recv().unwrap() else {
            panic!("expected Fit")
        };
        serde_json::from_str::<Value>(&command).unwrap()
    };
    let fit = next();
    assert_eq!(fit["width"], 768);
    assert_eq!(fit["height"], 412);
    pane.update(cx, |browser, cx| {
        browser.check_frame("previous", stale, cx);
        assert!(commands.is_empty());
        browser.check_frame("page", stale, cx);
        browser.check_frame("page", stale, cx);
        assert_eq!(next(), fit);
        assert!(commands.is_empty());
        browser.check_frame("page", size(768., 412.), cx);
        browser.check_frame("page", stale, cx);
        assert_eq!(next(), fit);
    });
    assert!(commands.is_empty());
}

#[gpui::test]
fn a_blocked_fit_keeps_release_slots_and_retires_old_sizes_across_reconnect_and_switch(
    cx: &mut TestAppContext,
) {
    use super::super::Phase;
    use super::Preset;
    use crate::panes::Pane;
    use gpui::{KeyUpEvent, Keystroke, MouseButton, px};
    use std::time::Duration;

    let (shell, pane, _requests, commands, cx) = mounted_page(cx, 4);
    cx.update(|window, _| window.activate_window());
    let resize = |width, cx: &mut gpui::VisualTestContext| {
        shell.update(cx, |shell, cx| {
            shell.panes.widths.insert(Pane::Browser, px(width));
            cx.notify();
        });
        cx.run_until_parked();
    };
    let advance = |ms, cx: &mut gpui::VisualTestContext| {
        cx.background_executor
            .advance_clock(Duration::from_millis(ms));
        cx.run_until_parked();
    };
    let read = |queue: &async_channel::Receiver<Frame>| {
        let Frame::Text(text) = queue.try_recv().expect("expected viewer command") else {
            panic!("expected text")
        };
        serde_json::from_str::<Value>(&text).unwrap()
    };
    resize(600., cx);
    pane.update(cx, |browser, cx| browser.pick_viewport(Preset::Mobile, cx));
    assert_eq!(
        read(&commands),
        json!({"type":"viewport","preset":"mobile"})
    );
    cx.run_until_parked();
    let at = cx.debug_bounds("browser-page").unwrap().center();
    cx.simulate_mouse_down(at, MouseButton::Left, Default::default());
    cx.simulate_keystrokes("a");
    resize(560., cx);
    pane.update(cx, |browser, cx| {
        browser.pick_viewport(Preset::Custom, cx);
        assert_eq!(browser.viewport.preset(), Preset::Mobile);
        assert!(browser.pointer_captured());
        assert_eq!(browser.held_keys(), 1);
    });
    advance(90, cx);
    cx.simulate_event(KeyUpEvent {
        keystroke: Keystroke::parse("a").unwrap(),
    });
    cx.simulate_mouse_up(at, MouseButton::Left, Default::default());
    for (kind, event) in [
        ("mouse", "down"),
        ("key", "down"),
        ("key", "up"),
        ("mouse", "up"),
    ] {
        let command = read(&commands);
        assert_eq!(command["type"], kind);
        assert_eq!(command["event"], event);
    }
    resize(580., cx);
    pane.update(cx, |browser, cx| browser.pick_viewport(Preset::Custom, cx));
    let fit =
        |width| json!({"type":"viewport","preset":"custom","width":width,"height":812,"scale":2.0});
    assert_eq!(read(&commands), fit(580));
    // Stagger the three deadlines so either obsolete timer would fire before
    // the final tab's Fit even if the old sender survived the reconnect.
    resize(640., cx);
    advance(30, cx);
    let mut state = pane.read_with(cx, |browser, _| browser.state.clone().unwrap());
    pane.update_in(cx, |browser, window, cx| {
        assert_eq!(browser.viewport.opening().unwrap().width, 640);
        assert!(browser.begin_reconnect(window, cx));
    });
    resize(520., cx);
    state.tabs.push(BrowserTab {
        tab_id: "next".into(),
        url: "https://example.org/next".into(),
        ..Default::default()
    });
    let (input, fresh) = async_channel::bounded(4);
    pane.update_in(cx, |browser, window, cx| {
        browser.phase = Phase::Watching;
        browser.input = Some(input);
        browser.accept(state.clone(), window, cx);
        browser.receive(frame_packet("last", 520, 812), window, cx);
    });
    cx.run_until_parked();
    advance(30, cx);
    let switch = json!({"type":"switchTab","tab":"next"});
    pane.update(cx, |browser, cx| {
        assert_eq!(browser.viewport.opening().unwrap().width, 520);
        assert!(browser.send(switch.clone(), cx));
    });
    assert_eq!(read(&fresh), switch);
    state.active_tab_id = "next".into();
    pane.update_in(cx, |browser, window, cx| {
        browser.accept(state, window, cx);
        browser.receive(frame_packet("next", 480, 812), window, cx);
    });
    resize(480., cx);
    advance(89, cx);
    assert!(commands.is_closed() && commands.is_empty());
    assert!(fresh.is_empty());
    advance(1, cx);
    assert_eq!(read(&fresh), fit(480));
    advance(90, cx);
    assert!(fresh.is_empty());
}

#[gpui::test]
fn fit_retries_a_saturated_channel_without_a_new_frame_or_user_input(cx: &mut TestAppContext) {
    use gpui::{px, size};
    use std::time::Duration;

    let (pane, cx, commands) = docked_browser(cx, 1);
    pane.update(cx, |browser, cx| {
        assert!(browser.send(json!({"type":"reload"}), cx));
    });
    cx.simulate_resize(size(px(768.), px(500.)));
    cx.run_until_parked();
    let settle = |cx: &mut gpui::VisualTestContext| {
        cx.background_executor
            .advance_clock(Duration::from_millis(90));
        cx.run_until_parked();
    };
    // The first failure shows the notice. The second leaves it unchanged.
    settle(cx);
    settle(cx);
    let Frame::Text(command) = commands.try_recv().unwrap() else {
        panic!("expected reload")
    };
    assert_eq!(
        serde_json::from_str::<Value>(&command).unwrap()["type"],
        "reload"
    );
    settle(cx);
    let Frame::Text(command) = commands.try_recv().expect("retry after the queue drained") else {
        panic!("expected viewport")
    };
    let fit = serde_json::from_str::<Value>(&command).unwrap();
    assert_eq!(fit["type"], "viewport");
    assert_eq!(fit["preset"], "custom");
    assert_eq!(fit["width"], 768);
}

#[gpui::test]
fn rejected_fit_preserves_the_device_and_can_retry_without_resizing(cx: &mut TestAppContext) {
    use super::Preset;
    let (pane, cx, commands) = docked_browser(cx, 1);
    pane.update(cx, |browser, cx| {
        browser.pick_viewport(Preset::Mobile, cx);
        assert!(commands.is_full());
        browser.pick_viewport(Preset::Custom, cx);
        assert_eq!(browser.viewport.preset(), Preset::Mobile);
        let Frame::Text(mobile) = commands.try_recv().unwrap() else {
            panic!("expected Phone")
        };
        assert_eq!(
            serde_json::from_str::<Value>(&mobile).unwrap()["preset"],
            "mobile"
        );
        browser.pick_viewport(Preset::Custom, cx);
        assert_eq!(browser.viewport.preset(), Preset::Custom);
        let Frame::Text(fit) = commands.try_recv().unwrap() else {
            panic!("expected Fit")
        };
        let command = serde_json::from_str::<Value>(&fit).unwrap();
        assert_eq!(command["preset"], "custom");
        assert_eq!(command["width"], 720);
        assert_eq!(command["height"], 392);
    });
}

#[gpui::test]
fn attached_chrome_rejects_presets_and_stale_resize_commands(cx: &mut TestAppContext) {
    use super::Preset;
    use gpui::{px, size};
    let (pane, cx, commands) = docked_browser(cx, 16);
    pane.update(cx, |browser, cx| {
        browser.state.as_mut().unwrap().real_chrome = true;
        browser.pick_viewport(Preset::Mobile, cx);
        browser.pick_viewport(Preset::Custom, cx);
        cx.notify();
    });
    cx.simulate_resize(size(px(800.), px(540.)));
    cx.run_until_parked();
    cx.background_executor
        .advance_clock(std::time::Duration::from_millis(100));
    cx.run_until_parked();
    assert!(commands.is_empty());
}

fn drag_events(commands: &async_channel::Receiver<Frame>) -> Vec<Value> {
    std::iter::from_fn(|| commands.try_recv().ok())
        .filter_map(|frame| match frame {
            Frame::Text(text) => Some(serde_json::from_str::<Value>(&text).unwrap()),
            _ => None,
        })
        .filter(|value| value["type"] == "mouse")
        .skip_while(|value| value["event"] != "down")
        .collect()
}

#[gpui::test]
fn address_composition_only_suppresses_inspection_while_focused(cx: &mut TestAppContext) {
    use gpui::{EntityInputHandler, Focusable};
    let (pane, cx, commands) = docked_browser(cx, 16);
    let address = pane.read_with(cx, |browser, _| browser.address.clone());
    pane.update_in(cx, |browser, window, cx| {
        browser.address.focus_handle(cx).focus(window)
    });
    cx.run_until_parked();
    address.update_in(cx, |input, window, cx| {
        input.replace_and_mark_text_in_range(None, "搜索", None, window, cx);
    });
    cx.simulate_keystrokes("f12");
    assert!(commands.is_empty());
    for tools in [false, true] {
        pane.update_in(cx, |browser, window, _| {
            if tools {
                browser.inspector.as_ref().unwrap().focus.focus(window);
            } else {
                browser.focus.focus(window);
            }
        });
        cx.run_until_parked();
        assert_inspector_shortcut(cx, &commands);
    }
}

#[gpui::test]
fn shift_enter_submits_the_committed_address_once(cx: &mut TestAppContext) {
    use gpui::{EntityInputHandler, Focusable};

    let (pane, cx, commands) = docked_browser(cx, 8);
    let address = pane.read_with(cx, |browser, _| browser.address.clone());
    address.update_in(cx, |input, window, cx| {
        input.focus_handle(cx).focus(window);
        input.set_value("", window, cx);
        input.replace_and_mark_text_in_range(None, "localhost:8080", None, window, cx);
    });
    cx.run_until_parked();
    cx.simulate_keystrokes("shift-enter");
    assert!(commands.is_empty());
    address.update_in(cx, |input, window, cx| {
        assert!(input.focus_handle(cx).is_focused(window));
        assert!(input.composing());
        input.unmark_text(window, cx);
    });
    cx.simulate_keystrokes("shift-enter");
    cx.run_until_parked();
    let Frame::Text(text) = commands.try_recv().unwrap() else {
        panic!("expected navigation");
    };
    assert_eq!(
        serde_json::from_str::<Value>(&text).unwrap(),
        json!({"type":"navigate", "url":"http://localhost:8080"})
    );
    assert!(commands.is_empty());
    cx.update(|window, cx| assert!(pane.read(cx).focus.is_focused(window)));
}

#[gpui::test]
fn address_paste_stays_local_and_a_full_queue_keeps_the_draft(cx: &mut TestAppContext) {
    use gpui::{ClipboardItem, Focusable};
    let (pane, cx, commands) = docked_browser(cx, 2);
    pane.update_in(cx, |browser, window, cx| {
        browser.address.focus_handle(cx).focus(window);
        cx.write_to_clipboard(ClipboardItem::new_string("two\n世界".into()));
    });
    cx.run_until_parked();
    cx.dispatch_action(harness_input::Edit::SelectAll);
    cx.dispatch_action(harness_input::Edit::Paste);
    assert!(commands.is_empty());
    pane.update_in(cx, |browser, _, cx| {
        assert_eq!(browser.address.read(cx).value(), "two 世界");
        for _ in 0..2 {
            browser
                .input
                .as_ref()
                .unwrap()
                .try_send(Frame::Text("{}".into()))
                .unwrap();
        }
    });
    cx.simulate_keystrokes("enter");
    cx.run_until_parked();
    pane.update_in(cx, |browser, window, cx| {
        assert!(browser.address.focus_handle(cx).is_focused(window));
        assert_eq!(browser.address.read(cx).value(), "two 世界");
    });
    assert_eq!(commands.len(), 2);
}

#[gpui::test]
fn delayed_blank_snapshot_keeps_the_submitted_address_until_navigation_arrives(
    cx: &mut TestAppContext,
) {
    use super::super::Phase;
    let (pane, cx) = toolbar_fixture(cx);
    let (input, commands) = async_channel::bounded(8);
    let snapshot = |url: &str, loading: bool| BrowserState {
        session_id: "s".into(),
        running: true,
        active_tab_id: "page".into(),
        tabs: vec![BrowserTab {
            tab_id: "page".into(),
            url: url.into(),
            loading,
            ..Default::default()
        }],
        ..Default::default()
    };
    pane.update_in(cx, |browser, window, cx| {
        browser.phase = Phase::Watching;
        browser.input = Some(input);
        browser.accept(snapshot("about:blank", false), window, cx);
    });
    cx.run_until_parked();
    let address = cx.debug_bounds("browser-address").unwrap();
    cx.simulate_click(address.center(), Default::default());
    cx.simulate_keystrokes("e x a m p l e enter");
    cx.run_until_parked();
    let url = "https://duckduckgo.com/?q=example";
    let mut navigations = 0;
    while let Ok(Frame::Text(text)) = commands.try_recv() {
        let command: Value = serde_json::from_str(&text).unwrap();
        if command["type"] != "viewport" {
            assert_eq!(command, json!({"type":"navigate", "url":url}));
            navigations += 1;
        }
    }
    assert_eq!(navigations, 1);
    for (reported, loading, expected) in [
        ("about:blank", true, "example"),
        ("", true, "example"),
        (url, false, url),
    ] {
        pane.update_in(cx, |browser, window, cx| {
            browser.accept(snapshot(reported, loading), window, cx)
        });
        cx.run_until_parked();
        cx.update(|window, cx| {
            let browser = pane.read(cx);
            assert!(browser.focus.is_focused(window));
            assert_eq!(browser.address.read(cx).value(), expected);
        });
    }
}

#[gpui::test]
fn address_composition_waits_for_commit_and_navigation_restores_page_focus(
    cx: &mut TestAppContext,
) {
    use gpui::EntityInputHandler;
    let (pane, cx, commands) = docked_browser(cx, 16);
    let address = pane.read_with(cx, |browser, _| browser.address.clone());
    let field = cx.debug_bounds("browser-address").unwrap();
    cx.simulate_click(field.center(), Default::default());
    cx.run_until_parked();
    cx.dispatch_action(harness_input::Edit::SelectAll);
    address.update_in(cx, |input, window, cx| {
        input.replace_and_mark_text_in_range(None, "поиск", None, window, cx);
    });
    cx.simulate_keystrokes("enter");
    assert!(commands.is_empty());
    address.update_in(cx, |input, window, cx| input.unmark_text(window, cx));
    cx.simulate_keystrokes("enter");
    cx.run_until_parked();
    let Frame::Text(text) = commands.try_recv().unwrap() else {
        panic!("expected navigation")
    };
    let url = "https://duckduckgo.com/?q=%D0%BF%D0%BE%D0%B8%D1%81%D0%BA";
    assert_eq!(
        serde_json::from_str::<Value>(&text).unwrap(),
        json!({"type": "navigate", "url": url})
    );
    assert!(commands.is_empty());
    pane.update_in(cx, |browser, window, cx| {
        for loading in [true, false] {
            let mut snapshot = browser.state.clone().unwrap();
            snapshot.tabs[0].url = url.into();
            snapshot.tabs[0].loading = loading;
            browser.accept(snapshot, window, cx);
            assert!(browser.focus.is_focused(window));
            assert_eq!(address.read(cx).value(), url);
        }
    });
    cx.run_until_parked();
    assert_inspector_shortcut(cx, &commands);
}

#[gpui::test]
fn delete_follows_the_keyboard_cursor_before_selection_is_acknowledged(cx: &mut TestAppContext) {
    let (pane, cx, commands) = docked_browser(cx, 16);
    let mut snapshot = pane.read_with(cx, |browser, _| browser.state.clone().unwrap());
    snapshot.tabs.extend(["b", "c"].map(|id| BrowserTab {
        tab_id: id.into(),
        title: id.into(),
        ..Default::default()
    }));
    pane.update_in(cx, |browser, window, cx| {
        browser.accept(snapshot.clone(), window, cx)
    });
    cx.run_until_parked();
    let current = cx
        .debug_bounds("menu-trigger-browser-menu-page")
        .expect("active tab");
    assert!(cx.debug_bounds("menu-trigger-browser-menu-b").is_some());
    assert!(cx.debug_bounds("menu-trigger-browser-menu-c").is_some());
    cx.simulate_click(current.center(), Default::default());
    cx.run_until_parked();
    let received = || {
        let Frame::Text(text) = commands.try_recv().unwrap() else {
            panic!("expected a tab command")
        };
        serde_json::from_str::<Value>(&text).unwrap()
    };
    cx.simulate_keystrokes("right right delete");
    cx.run_until_parked();
    assert_eq!(received(), json!({"type":"switchTab","tab":"b"}));
    assert_eq!(received(), json!({"type":"closeTab","tab":"c"}));
    snapshot.tabs.retain(|tab| tab.tab_id != "c");
    snapshot.active_tab_id = "b".into();
    pane.update_in(cx, |browser, window, cx| {
        browser.accept(snapshot, window, cx);
        assert!(browser.switching.is_none());
    });
    cx.run_until_parked();
    assert!(commands.is_empty());
    assert!(cx.debug_bounds("menu-trigger-browser-menu-b").is_some());
    assert!(cx.debug_bounds("menu-trigger-browser-menu-page").is_some());
    cx.simulate_keystrokes("left delete");
    cx.run_until_parked();
    assert_eq!(received(), json!({"type":"switchTab","tab":"page"}));
    assert_eq!(received(), json!({"type":"closeTab","tab":"page"}));
    pane.update_in(cx, |browser, window, cx| {
        let mut state = browser.state.clone().unwrap();
        state.active_tab_id = "page".into();
        browser.accept(state.clone(), window, cx);
        assert!(!browser.send(json!({"type":"paste","text":"blocked"}), cx));
        state.active_tab_id = "b".into();
        state.tabs.retain(|tab| tab.tab_id == "b");
        browser.accept(state, window, cx);
        assert!(browser.switching.is_none());
        assert_eq!(browser.tab().unwrap().tab_id, "b");
    });
}

#[gpui::test]
fn closing_a_background_tab_preserves_the_active_address_composition(cx: &mut TestAppContext) {
    use gpui::{EntityInputHandler, Focusable, MouseButton, point, px};
    let (pane, cx, commands) = docked_browser(cx, 16);
    let address = pane.read_with(cx, |browser, _| browser.address.clone());
    let original = pane.read_with(cx, |browser, _| browser.state.clone().unwrap());
    pane.update_in(cx, |browser, window, cx| {
        let mut snapshot = original.clone();
        snapshot.tabs.push(BrowserTab {
            tab_id: "background".into(),
            title: "Background".into(),
            ..Default::default()
        });
        browser.accept(snapshot, window, cx);
        address.focus_handle(cx).focus(window);
    });
    cx.run_until_parked();
    cx.dispatch_action(harness_input::Edit::SelectAll);
    address.update_in(cx, |input, window, cx| {
        input.replace_and_mark_text_in_range(None, "поиск", Some(1..4), window, cx);
    });
    let verify = |cx: &mut gpui::VisualTestContext| {
        cx.update(|window, cx| {
            let field = address.read(cx);
            assert!(field.focus_handle(cx).is_focused(window));
            assert!(field.composing());
            assert_eq!(field.value(), "поиск");
            assert_eq!(field.selection(), 2..8);
        });
    };
    let tab = cx
        .debug_bounds("menu-trigger-browser-menu-background")
        .unwrap();
    let close = point(tab.right() - px(13.5), tab.center().y);
    cx.simulate_mouse_move(close, None, Default::default());
    cx.simulate_mouse_down(close, MouseButton::Left, Default::default());
    cx.run_until_parked();
    verify(cx);
    cx.simulate_mouse_up(close, MouseButton::Left, Default::default());
    cx.run_until_parked();
    verify(cx);
    let Frame::Text(text) = commands.try_recv().unwrap() else {
        panic!("expected closeTab")
    };
    assert_eq!(
        serde_json::from_str::<Value>(&text).unwrap(),
        json!({"type":"closeTab","tab":"background"})
    );
    pane.update_in(cx, |browser, window, cx| {
        browser.accept(original, window, cx)
    });
    cx.run_until_parked();
    verify(cx);
    cx.simulate_keystrokes("f12");
    assert!(commands.is_empty());
}

#[gpui::test]
fn address_composition_belongs_to_one_tab_even_when_the_urls_match(cx: &mut TestAppContext) {
    use gpui::{EntityInputHandler, Focusable};
    let (pane, cx, commands) = docked_browser(cx, 16);
    let address = pane.read_with(cx, |browser, _| browser.address.clone());
    let mut snapshot = pane.read_with(cx, |browser, _| browser.state.clone().unwrap());
    let url = snapshot.tabs[0].url.clone();
    address.update_in(cx, |input, window, cx| input.focus_handle(cx).focus(window));
    cx.run_until_parked();

    for switched in [false, true] {
        cx.dispatch_action(harness_input::Edit::SelectAll);
        address.update_in(cx, |input, window, cx| {
            input.replace_and_mark_text_in_range(None, &url, Some(0..5), window, cx);
        });
        if switched {
            snapshot.active_tab_id = "other".into();
            snapshot.tabs[0].tab_id = "other".into();
        }
        for title in ["First", "Updated"] {
            snapshot.tabs[0].title = title.into();
            pane.update_in(cx, |browser, window, cx| {
                browser.accept(snapshot.clone(), window, cx);
                let input = address.read(cx);
                assert!(input.focus_handle(cx).is_focused(window));
                assert_eq!(input.value(), url);
                assert_eq!(input.composing(), !switched);
            });
            cx.run_until_parked();
        }
        if !switched {
            cx.simulate_keystrokes("f12");
            assert!(commands.is_empty());
            address.update_in(cx, |input, window, cx| {
                assert_eq!(input.selection(), 0..5);
                input.replace_text_in_range(None, "", window, cx);
            });
        }
        assert_inspector_shortcut(cx, &commands);
    }
}

fn dock_bounds(
    cx: &mut gpui::VisualTestContext,
) -> (gpui::Bounds<gpui::Pixels>, gpui::Bounds<gpui::Pixels>) {
    cx.run_until_parked();
    let page = cx
        .debug_bounds("browser-page")
        .expect("painted page after frame decode");
    let inspector = cx
        .debug_bounds("browser-inspector")
        .expect("painted dock after frame decode");
    assert!(
        page.right() < inspector.right(),
        "the dock must expose a separate target"
    );
    (page, inspector)
}

#[gpui::test]
fn page_drag_crossing_the_inspector_keeps_its_button_and_releases_once(cx: &mut TestAppContext) {
    use gpui::{MouseButton, MouseDownEvent, MouseUpEvent, point, px};
    let (pane, cx, commands) = docked_browser(cx, 16);
    for (button, name, click_count) in [
        (MouseButton::Left, "left", 2),
        (MouseButton::Right, "right", 1),
    ] {
        let (page, tools) = dock_bounds(cx);
        let start = page.center();
        let end = point(tools.right() - px(4.), start.y);
        cx.simulate_event(MouseDownEvent {
            button,
            position: start,
            click_count,
            modifiers: Default::default(),
            first_mouse: false,
        });
        cx.simulate_mouse_move(end, button, Default::default());
        cx.simulate_event(MouseUpEvent {
            button,
            position: end,
            click_count,
            modifiers: Default::default(),
        });
        cx.simulate_mouse_up(end, button, Default::default());
        assert!(!pane.read_with(cx, |browser, _| browser.pointer_captured()));
        let events = drag_events(&commands);
        assert_eq!(events.len(), 3, "{events:?}");
        for (command, edge) in events.iter().zip(["down", "move", "up"]) {
            assert_eq!(command["event"], edge);
            assert_eq!(command["button"], name);
            assert!(command.get("tab").is_none(), "{command}");
            if edge != "move" {
                assert_eq!(command["clickCount"], click_count);
            }
            if edge != "down" {
                assert_eq!(command["x"].as_f64(), Some(400.));
            }
        }
    }
}

#[gpui::test]
fn dragging_inspector_splitter_over_page_preserves_target_and_coordinates(cx: &mut TestAppContext) {
    use gpui::{MouseButton, point, px};
    let (_pane, cx, commands) = docked_browser(cx, 16);
    let (page, inspector) = dock_bounds(cx);
    let start = point(inspector.center().x + px(4.), inspector.center().y);
    let end = page.center();
    assert!(!page.contains(&start));
    cx.simulate_mouse_move(start, None, Default::default());
    cx.simulate_mouse_down(start, MouseButton::Left, Default::default());
    cx.simulate_mouse_move(end, MouseButton::Left, Default::default());
    cx.simulate_mouse_up(end, MouseButton::Left, Default::default());
    cx.run_until_parked();
    let events = drag_events(&commands);
    assert_eq!(events.len(), 3, "{events:?}");
    for (command, kind) in events.iter().zip(["down", "move", "up"]) {
        assert_eq!(command["tab"], "tools");
        assert_eq!(command["event"], kind);
        if kind != "down" {
            assert!((command["x"].as_f64().unwrap() - 200.).abs() < 1.);
        }
    }
}

fn activate_settings_item(cx: &mut gpui::VisualTestContext) {
    // The focused GPUI menu trigger clicks on release. simulate_keystrokes sends only key down.
    cx.simulate_keystrokes("enter");
    cx.simulate_event(gpui::KeyUpEvent {
        keystroke: gpui::Keystroke::parse("enter").unwrap(),
    });
    cx.run_until_parked();
}

#[gpui::test]
fn inspector_shortcut_dismisses_settings_and_reopening_starts_at_copy(cx: &mut TestAppContext) {
    let (pane, cx, commands) = docked_browser(cx, 16);
    // GPUI reports focus paths to popup dismissal listeners only for active windows.
    cx.update(|window, _| window.activate_window());
    cx.run_until_parked();
    let settings = cx
        .debug_bounds("menu-trigger-browser-settings")
        .unwrap()
        .center();
    cx.simulate_click(settings, Default::default());
    cx.run_until_parked();
    let menu_focused = |window: &gpui::Window, cx: &gpui::App| {
        pane.read(cx)
            .settings_focus
            .as_ref()
            .and_then(gpui::WeakFocusHandle::upgrade)
            .is_some_and(|focus| focus.is_focused(window))
    };
    cx.update(|window, cx| assert!(menu_focused(window, cx)));
    assert_inspector_shortcut(cx, &commands);
    cx.update(|window, cx| assert!(pane.read(cx).focus.is_focused(window)));

    // Reopen before Chrome has reported the undock. DevTools is an action, not a selection.
    cx.simulate_click(settings, Default::default());
    cx.run_until_parked();
    cx.update(|window, cx| assert!(menu_focused(window, cx)));
    activate_settings_item(cx);
    cx.update(|_, cx| {
        assert_eq!(
            cx.read_from_clipboard()
                .and_then(|item| item.text())
                .as_deref(),
            Some("https://example.org")
        );
    });
}

#[gpui::test]
fn inspector_shortcut_keeps_working_before_the_page_frame(cx: &mut TestAppContext) {
    use gpui::Focusable;
    let (pane, cx, commands) = docked_browser(cx, 16);
    cx.update(|window, cx| {
        pane.update(cx, |browser, cx| {
            browser.surface.clear(Some(window), cx);
            cx.notify();
        });
    });
    cx.run_until_parked();
    let settings = cx
        .debug_bounds("menu-trigger-browser-settings")
        .unwrap()
        .center();
    cx.simulate_click(settings, Default::default());
    cx.run_until_parked();
    assert_inspector_shortcut(cx, &commands);
    cx.update(|window, cx| assert!(pane.read(cx).address.focus_handle(cx).is_focused(window)));
    assert_inspector_shortcut(cx, &commands);
}

#[gpui::test]
fn closing_focused_inspector_routes_shortcuts_back_to_page(cx: &mut TestAppContext) {
    let (pane, cx, commands) = docked_browser(cx, 16);
    cx.update(|window, cx| {
        pane.update(cx, |browser, cx| {
            browser.inspector.as_ref().unwrap().focus.focus(window);
            browser.dock(&Value::Null, window, cx);
            assert!(browser.focus.is_focused(window));
            cx.notify();
        })
    });
    cx.run_until_parked();
    assert_inspector_shortcut(cx, &commands);
}

#[gpui::test]
fn reconnecting_after_inspector_focus_keeps_shortcuts_on_the_new_page(cx: &mut TestAppContext) {
    use super::super::Phase;

    let (pane, cx, commands) = docked_browser(cx, 16);
    let (state, input) = cx.update(|window, cx| {
        pane.update(cx, |browser, cx| {
            browser.inspector.as_ref().unwrap().focus.focus(window);
            let state = browser.state.clone().unwrap();
            let input = browser.input.clone().unwrap();
            assert!(browser.begin_reconnect(window, cx));
            assert!(browser.inspector.is_none());
            assert!(browser.focus.is_focused(window));
            (state, input)
        })
    });
    cx.run_until_parked();
    cx.simulate_keystrokes("f12");
    cx.run_until_parked();
    assert!(commands.is_empty());
    cx.update(|window, cx| {
        pane.update(cx, |browser, cx| {
            browser.phase = Phase::Watching;
            browser.input = Some(input);
            browser.accept(state, window, cx);
            browser.receive(frame_packet("page", 720, 392), window, cx);
        });
    });
    cx.run_until_parked();
    assert_inspector_shortcut(cx, &commands);
}

fn assert_inspector_shortcut(
    cx: &mut gpui::VisualTestContext,
    commands: &async_channel::Receiver<Frame>,
) {
    cx.simulate_keystrokes("f12");
    cx.run_until_parked();
    let events: Vec<_> = std::iter::from_fn(|| commands.try_recv().ok())
        .filter_map(|frame| match frame {
            Frame::Text(text) => Some(serde_json::from_str::<Value>(&text).unwrap()),
            _ => None,
        })
        .filter(|event| matches!(event["type"].as_str(), Some("devTools" | "key")))
        .collect();
    assert_eq!(events, [json!({"type":"devTools"})]);
}

#[gpui::test]
fn closing_inspector_preserves_address_focus(cx: &mut TestAppContext) {
    use gpui::Focusable;
    let (pane, cx, _) = docked_browser(cx, 16);
    cx.update(|window, cx| {
        pane.update(cx, |browser, cx| {
            let address = browser.address.focus_handle(cx);
            address.focus(window);
            browser.dock(&Value::Null, window, cx);
            assert!(address.is_focused(window));
        })
    });
}

#[gpui::test]
fn closing_focused_inspector_on_blank_page_focuses_address(cx: &mut TestAppContext) {
    use gpui::Focusable;
    let (pane, cx, _) = docked_browser(cx, 16);
    cx.update(|window, cx| {
        pane.update(cx, |browser, cx| {
            browser.state.as_mut().unwrap().tabs[0].url = "about:blank".into();
            browser.inspector.as_ref().unwrap().focus.focus(window);
            browser.dock(&Value::Null, window, cx);
            assert!(browser.address.focus_handle(cx).is_focused(window));
        })
    });
}

#[gpui::test]
fn rejected_wheel_bursts_report_failure_once_without_repeated_redraws(cx: &mut TestAppContext) {
    use gpui::{ScrollDelta, ScrollWheelEvent, point, px};
    use std::{cell::Cell, rc::Rc};
    let (pane, cx, commands) = docked_browser(cx, 2);
    let position = cx.debug_bounds("browser-page").unwrap().center();
    commands.close();
    let redraws = Rc::new(Cell::new(0));
    let _watch = cx.update(|_, cx| {
        let redraws = redraws.clone();
        cx.observe(&pane, move |_, _| redraws.set(redraws.get() + 1))
    });
    for _ in 0..8 {
        cx.simulate_event(ScrollWheelEvent {
            position,
            delta: ScrollDelta::Pixels(point(px(0.), px(-1.))),
            ..Default::default()
        });
    }
    assert_eq!(
        pane.read_with(cx, |browser, _| browser.notice),
        Some(harness_locales::tt("browser.connection.updateFailed"))
    );
    assert_eq!(redraws.get(), 1);
}

#[gpui::test]
fn inspector_drag_reserves_the_last_slot_for_release(cx: &mut TestAppContext) {
    use gpui::{MouseButton, point, px};
    let (pane, cx, commands) = docked_browser(cx, 2);
    let inspector = cx.debug_bounds("browser-inspector").unwrap();
    let page = cx.debug_bounds("browser-page").unwrap();
    let start = point(inspector.center().x + px(4.), inspector.center().y);
    cx.simulate_mouse_down(start, MouseButton::Left, Default::default());
    cx.simulate_mouse_move(page.center(), MouseButton::Left, Default::default());
    cx.simulate_mouse_up(page.center(), MouseButton::Left, Default::default());
    for kind in ["down", "up"] {
        let Frame::Text(text) = commands.try_recv().unwrap() else {
            panic!("expected pointer command")
        };
        let command: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(command["tab"], "tools");
        assert_eq!(command["event"], kind);
    }
    assert!(!pane.read_with(cx, |browser, _| browser.pointer_captured()));
}

#[gpui::test]
fn wheel_at_page_edges_stays_remote_but_host_scroll_works_outside(cx: &mut TestAppContext) {
    use gpui::{
        Context, Entity, IntoElement, Render, ScrollDelta, ScrollWheelEvent, Window, div, point,
        prelude::*, px,
    };
    struct Host {
        browser: Entity<Browser>,
        scrolls: usize,
    }
    impl Render for Host {
        fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
            div()
                .size_full()
                .pt(px(24.))
                .on_scroll_wheel(cx.listener(|host, _, _, _| host.scrolls += 1))
                .child(self.browser.clone())
        }
    }

    let (pane, cx, commands) = docked_browser(cx, 8);
    let host = cx.update(|window, cx| {
        window.replace_root(cx, |_, _| Host {
            browser: pane,
            scrolls: 0,
        })
    });
    cx.run_until_parked();
    let page = cx.debug_bounds("browser-page").unwrap();
    let wheel = |position, dy| ScrollWheelEvent {
        position,
        delta: ScrollDelta::Pixels(point(px(0.), px(dy))),
        ..Default::default()
    };
    cx.simulate_event(wheel(point(page.center().x, page.top() + px(1.)), 1500.));
    cx.simulate_event(wheel(
        point(page.center().x, page.bottom() - px(1.)),
        -1500.,
    ));
    assert_eq!(host.read_with(cx, |host, _| host.scrolls), 0);
    let deltas = std::iter::from_fn(|| commands.try_recv().ok())
        .filter_map(|command| match command {
            Frame::Text(text) => Some(serde_json::from_str::<Value>(&text).unwrap()),
            _ => None,
        })
        .filter(|message| message["event"] == "wheel")
        .map(|message| message["deltaY"].as_f64().unwrap())
        .collect::<Vec<_>>();
    assert_eq!(deltas, [-1500., 1500.]);
    cx.simulate_event(wheel(point(px(8.), px(8.)), -24.));
    assert_eq!(host.read_with(cx, |host, _| host.scrolls), 1);
    assert!(commands.is_empty());
}

#[gpui::test]
fn page_hover_does_not_turn_into_a_drag_after_inspector_press(cx: &mut TestAppContext) {
    use gpui::{MouseButton, ScrollWheelEvent, point, px};
    let (_pane, cx, commands) = docked_browser(cx, 16);
    let inspector = cx.debug_bounds("browser-inspector").unwrap();
    let page = cx.debug_bounds("browser-page").unwrap();
    let start = point(inspector.center().x + px(4.), inspector.center().y);
    cx.simulate_mouse_move(page.center(), None, Default::default());
    cx.simulate_mouse_down(start, MouseButton::Left, Default::default());
    // GPUI test windows do not run frame callbacks. A wheel event also flushes pending motion.
    cx.simulate_event(ScrollWheelEvent {
        position: page.center(),
        ..Default::default()
    });
    cx.simulate_mouse_up(start, MouseButton::Left, Default::default());
    let events = drag_events(&commands);
    assert_eq!(events.len(), 3, "{events:?}");
    assert_eq!(events[1]["event"], "wheel");
    assert_eq!(events[2]["event"], "up");
}

#[gpui::test]
fn paste_routes_unicode_text_once_to_the_focused_browser_surface(cx: &mut TestAppContext) {
    use gpui::{ClipboardItem, KeyDownEvent, KeyUpEvent, Keystroke, point, px};
    let (pane, cx, commands) = docked_browser(cx, 16);
    let page = cx.debug_bounds("browser-page").unwrap();
    let inspector = cx.debug_bounds("browser-inspector").unwrap();
    let shortcut = if cfg!(target_os = "macos") {
        "cmd-v"
    } else {
        "ctrl-v"
    };
    let content = "поиск 世界\n🦀";
    cx.update(|_, cx| cx.write_to_clipboard(ClipboardItem::new_string(content.into())));
    for (location, tab) in [
        (
            point(inspector.center().x + px(4.), inspector.center().y),
            Some("tools"),
        ),
        (page.center(), None),
    ] {
        cx.simulate_click(location, Default::default());
        assert_eq!(drag_events(&commands).len(), 2);
        cx.simulate_keystrokes(shortcut);
        pane.update_in(cx, |browser, window, _| {
            if tab.is_some() {
                browser.focus.focus(window);
            } else {
                browser.inspector.as_ref().unwrap().focus.focus(window);
            }
        });
        cx.run_until_parked();
        cx.simulate_event(KeyDownEvent {
            keystroke: Keystroke::parse(shortcut).unwrap(),
            is_held: true,
        });
        cx.simulate_event(KeyUpEvent {
            keystroke: Keystroke::parse(shortcut).unwrap(),
        });
        assert_eq!(pane.read_with(cx, |browser, _| browser.held_keys()), 0);
        let Frame::Text(text) = commands.try_recv().unwrap() else {
            panic!("expected paste")
        };
        let command: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(command["type"], "paste");
        assert_eq!(command["text"], content);
        assert_eq!(command["tab"].as_str(), tab);
        assert!(commands.is_empty());
    }
    cx.update(|_, cx| cx.write_to_clipboard(ClipboardItem::new_string(String::new())));
    cx.simulate_keystrokes(shortcut);
    assert!(commands.is_empty());
}

#[gpui::test]
fn pending_hover_cannot_displace_key_release(cx: &mut TestAppContext) {
    use gpui::{KeyUpEvent, Keystroke};
    let (_pane, cx, commands) = docked_browser(cx, 2);
    let page = cx.debug_bounds("browser-page").unwrap();
    cx.simulate_click(page.center(), Default::default());
    assert_eq!(drag_events(&commands).len(), 2);
    cx.simulate_keystrokes("a");
    cx.simulate_mouse_move(page.center(), None, Default::default());
    cx.simulate_event(KeyUpEvent {
        keystroke: Keystroke::parse("a").unwrap(),
    });
    for kind in ["down", "up"] {
        let Frame::Text(text) = commands.try_recv().unwrap() else {
            panic!("expected key command")
        };
        let command: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(command["type"], "key", "{command}");
        assert_eq!(command["event"], kind);
        assert_eq!(command["code"], "KeyA");
    }
}

#[gpui::test]
fn inspector_drag_keeps_both_key_and_pointer_release_slots(cx: &mut TestAppContext) {
    use gpui::{KeyUpEvent, Keystroke, MouseButton, point, px};
    let (_pane, cx, commands) = docked_browser(cx, 4);
    let inspector = cx.debug_bounds("browser-inspector").unwrap();
    let page = cx.debug_bounds("browser-page").unwrap();
    let start = point(inspector.center().x + px(4.), inspector.center().y);
    cx.simulate_mouse_down(start, MouseButton::Left, Default::default());
    cx.simulate_keystrokes("a");
    cx.simulate_mouse_move(page.center(), MouseButton::Left, Default::default());
    cx.simulate_event(KeyUpEvent {
        keystroke: Keystroke::parse("a").unwrap(),
    });
    cx.simulate_mouse_up(page.center(), MouseButton::Left, Default::default());
    for (kind, event) in [
        ("mouse", "down"),
        ("key", "down"),
        ("key", "up"),
        ("mouse", "up"),
    ] {
        let Frame::Text(text) = commands.try_recv().unwrap() else {
            panic!("expected input command")
        };
        let command: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(command["tab"], "tools");
        assert_eq!(command["type"], kind, "{command}");
        assert_eq!(command["event"], event);
    }
}

#[gpui::test]
fn repeated_key_reserves_one_release_until_focus_leaves(cx: &mut TestAppContext) {
    let (pane, cx, commands) = docked_browser(cx, 3);
    // GPUI emits blur only when the previous frame had an active window.
    cx.update(|window, _| window.activate_window());
    cx.run_until_parked();
    let page = cx.debug_bounds("browser-page").unwrap();
    cx.simulate_click(page.center(), Default::default());
    assert_eq!(drag_events(&commands).len(), 2);
    cx.run_until_parked();
    cx.update(|window, cx| {
        assert!(window.is_window_active());
        assert!(pane.read(cx).focus.is_focused(window));
    });
    cx.simulate_keystrokes("a a");
    assert_eq!(pane.read_with(cx, |browser, _| browser.held_keys()), 1);
    let address = cx.debug_bounds("browser-address").unwrap();
    cx.simulate_click(address.center(), Default::default());
    cx.run_until_parked();
    assert_eq!(pane.read_with(cx, |browser, _| browser.held_keys()), 0);
    for kind in ["down", "down", "up"] {
        let Frame::Text(text) = commands.try_recv().unwrap() else {
            panic!("expected key command")
        };
        let command: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(command["type"], "key");
        assert_eq!(command["event"], kind);
    }
}

fn scroll_delta(dy: f64) -> Value {
    json!({"type":"mouse","event":"wheel","x":8,"y":9,"modifiers":0,"deltaX":0.25,"deltaY":dy})
}

fn advance_input(cx: &mut gpui::VisualTestContext) {
    cx.background_executor
        .advance_clock(std::time::Duration::from_millis(8));
    cx.run_until_parked();
}

#[gpui::test]
fn group_close_retries_only_live_unpinned_targets_until_selection_changes(cx: &mut TestAppContext) {
    let (pane, cx, commands) = docked_browser(cx, 1);
    let targets = ["first", "pinned", "gone", "second", "third"].map(String::from);
    pane.update(cx, |browser, cx| {
        browser
            .state
            .as_mut()
            .unwrap()
            .tabs
            .extend(targets.iter().map(|id| BrowserTab {
                tab_id: id.clone(),
                ..Default::default()
            }));
        browser.tab_command(&TabCommand::Close(targets.into()), cx);
        assert!(commands.is_full());
        browser.tab_command(&TabCommand::Pin("pinned".into(), true), cx);
        browser
            .state
            .as_mut()
            .unwrap()
            .tabs
            .retain(|tab| tab.tab_id != "gone");
    });
    let receive = || {
        let Frame::Text(text) = commands.try_recv().unwrap() else {
            panic!("expected tab command")
        };
        serde_json::from_str::<Value>(&text).unwrap()
    };
    assert_eq!(receive(), json!({"type":"closeTab","tab":"first"}));
    advance_input(cx);
    assert_eq!(receive(), json!({"type":"closeTab","tab":"second"}));
    pane.update(cx, |browser, cx| {
        assert!(browser.send(json!({"type":"switchTab","tab":"third"}), cx));
    });
    assert_eq!(receive(), json!({"type":"switchTab","tab":"third"}));
    advance_input(cx);
    assert!(commands.is_empty());
}

#[gpui::test]
fn full_channel_preserves_wheel_totals_targets_and_the_last_fraction(cx: &mut TestAppContext) {
    let (pane, cx, commands) = docked_browser(cx, 2);
    pane.update(cx, |browser, cx| {
        for _ in 0..70 {
            assert!(browser.send(scroll_delta(1.25), cx));
        }
        let mut command = scroll_delta(-0.125);
        command["modifiers"] = 8.into();
        assert!(browser.send(command.clone(), cx));
        command["x"] = 10.into();
        assert!(browser.send(command.clone(), cx));
        command["tab"] = "tools".into();
        assert!(browser.send(command, cx));
    });
    for _ in 0..2 {
        assert_eq!(next_wheel(&commands)["deltaY"], 1.25);
    }
    advance_input(cx);
    let combined = next_wheel(&commands);
    assert_eq!(combined["deltaY"], 85.);
    assert_eq!(combined["deltaX"], 17.);
    let shift = next_wheel(&commands);
    assert_eq!(shift["modifiers"], 8);
    assert_eq!(shift["x"], 8);
    advance_input(cx);
    let moved = next_wheel(&commands);
    assert_eq!(moved["x"], 10);
    assert!(moved.get("tab").is_none());
    let tools = next_wheel(&commands);
    assert_eq!(tools["tab"], "tools");
    assert_eq!(tools["deltaY"], -0.125);
    assert!(commands.is_empty());
}

#[gpui::test]
fn recovered_writer_delivers_click_and_paste_before_wheel_retry(cx: &mut TestAppContext) {
    let (pane, cx, commands) = docked_browser(cx, 3);
    let (page, _) = dock_bounds(cx);
    for click in [true, false] {
        pane.update(cx, |browser, cx| {
            for _ in 0..4 {
                assert!(browser.send(scroll_delta(1.), cx));
            }
        });
        for _ in 0..3 {
            next_wheel(&commands);
        }
        assert!(commands.is_empty());
        if click {
            cx.simulate_click(page.center(), Default::default());
            cx.update(|window, cx| assert!(pane.read(cx).focus.is_focused(window)));
            next_wheel(&commands);
            let events = drag_events(&commands);
            assert_eq!(events.len(), 2);
            assert_eq!(events[0]["event"], "down");
            assert_eq!(events[1]["event"], "up");
        } else {
            let paste = json!({"type":"paste","text":"世界"});
            pane.update(cx, |browser, cx| {
                assert!(browser.send(paste.clone(), cx));
                assert!(browser.notice.is_none());
            });
            next_wheel(&commands);
            let Frame::Text(text) = commands.try_recv().unwrap() else {
                panic!("expected paste");
            };
            assert_eq!(serde_json::from_str::<Value>(&text).unwrap(), paste);
        }
    }
    advance_input(cx);
    assert!(commands.is_empty());
}

#[gpui::test]
fn wheel_backlog_preserves_click_order_and_release_reservation(cx: &mut TestAppContext) {
    let (pane, cx, commands) = docked_browser(cx, 2);
    pane.update(cx, |browser, cx| {
        for _ in 0..3 {
            assert!(browser.send(scroll_delta(1.), cx));
        }
        for event in ["down", "up"] {
            assert!(browser.send(
                json!({"type":"mouse","event":event,"button":"left","x":8,"y":9}),
                cx
            ));
        }
        assert!(browser.send(scroll_delta(-1.), cx));
    });
    for _ in 0..2 {
        next_wheel(&commands);
    }
    advance_input(cx);
    assert_eq!(next_wheel(&commands)["deltaY"], 1.);
    assert!(commands.is_empty(), "the press needs a release slot");
    advance_input(cx);
    let events = drag_events(&commands);
    assert_eq!(events.len(), 2);
    assert_eq!(events[0]["event"], "down");
    assert_eq!(events[1]["event"], "up");
    advance_input(cx);
    assert_eq!(next_wheel(&commands)["deltaY"], -1.);
}

#[gpui::test]
fn page_change_cancels_deferred_wheels_before_new_input(cx: &mut TestAppContext) {
    let (pane, cx, commands) = docked_browser(cx, 2);
    pane.update_in(cx, |browser, window, cx| {
        for _ in 0..3 {
            assert!(browser.send(scroll_delta(1.), cx));
        }
        let mut state = browser.state.clone().unwrap();
        state.active_tab_id = "next".into();
        state.tabs[0].tab_id = "next".into();
        browser.accept(state, window, cx);
    });
    for _ in 0..2 {
        next_wheel(&commands);
    }
    advance_input(cx);
    assert!(commands.is_empty());
}

#[gpui::test]
fn a_successful_send_clears_only_local_channel_failures(cx: &mut TestAppContext) {
    let (pane, cx, commands) = docked_browser(cx, 2);
    pane.update(cx, |browser, cx| {
        for _ in 0..2 {
            assert!(browser.send(scroll_delta(1.), cx));
        }
        assert!(!browser.send(json!({"type":"reload"}), cx));
        assert!(browser.notice.is_some());
        next_wheel(&commands);
        assert!(browser.send(scroll_delta(1.), cx));
        assert!(browser.notice.is_none());
        browser.report_input_failure(cx);
        next_wheel(&commands);
        assert!(browser.send(scroll_delta(1.), cx));
        assert!(browser.notice.is_some());
    });
}

fn next_wheel(commands: &async_channel::Receiver<Frame>) -> Value {
    let Frame::Text(text) = commands.try_recv().unwrap() else {
        panic!("expected wheel command")
    };
    let command: Value = serde_json::from_str(&text).unwrap();
    assert_eq!(command["type"], "mouse");
    assert_eq!(command["event"], "wheel", "{command}");
    command
}

#[gpui::test]
fn wheel_bursts_do_not_force_a_hover_dispatch_per_delta(cx: &mut TestAppContext) {
    use gpui::{ScrollDelta, ScrollWheelEvent, TouchPhase, point, px};
    let (pane, cx, commands) = docked_browser(cx, 3);
    let position = cx.debug_bounds("browser-page").unwrap().center();
    // A frame has not yet been presented. Hover must not use up the input
    // budget needed by the scroll, including the final fractional delta.
    for (phase, dy) in [
        (TouchPhase::Started, -3.5),
        (TouchPhase::Moved, -1.25),
        (TouchPhase::Ended, 0.125),
    ] {
        cx.simulate_mouse_move(position, None, Default::default());
        cx.simulate_event(ScrollWheelEvent {
            position,
            delta: ScrollDelta::Pixels(point(px(0.25), px(dy))),
            touch_phase: phase,
            ..Default::default()
        });
    }
    for dy in [3.5, 1.25, -0.125] {
        let wheel = next_wheel(&commands);
        assert!(wheel.get("tab").is_none());
        assert_eq!(wheel["deltaX"], -0.25);
        assert_eq!(wheel["deltaY"], dy);
    }
    assert!(commands.is_empty());
    assert!(pane.read_with(cx, |browser, _| browser.notice.is_none()));
}
