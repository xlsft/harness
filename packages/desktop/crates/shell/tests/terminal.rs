#[path = "test/fixtures/profile.rs"]
mod profile;
#[path = "test/fixtures/replay.rs"]
pub mod replay;
#[path = "test/fixtures/terminal.rs"]
mod terminal;
use gpui::{TestAppContext, px, size};
use harness_actions::socket::Frame;
use replay::{Replay, click};

#[gpui::test]
fn active_tab_routes_input_and_detaches_without_killing_the_shell(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    app.open(cx);
    app.finish(cx);
    click(cx, "tool-Terminal");
    let (output, input) = terminal::attach(&app, cx);
    let Frame::Text(message) = input.try_recv().unwrap() else {
        panic!("the terminal must fit its viewport before reading keyboard input")
    };
    let resize: serde_json::Value = serde_json::from_str(&message).unwrap();
    assert_eq!(resize["type"], "resize");
    assert!(resize["cols"].as_u64().unwrap() > 0 && resize["rows"].as_u64().unwrap() > 0);
    terminal::show(&app, "term-test", cx);
    assert!(app.commands.is_empty());
    cx.simulate_keystrokes("left");
    assert!(matches!(input.try_recv(), Ok(Frame::Binary(bytes)) if bytes == b"\x1b[D"));
    click(cx, "tool-Terminal");
    assert!(output.is_closed());
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn replay_reveals_agent_terminal_once_after_catchup(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    app.open(cx);
    terminal::show(&app, "term-test", cx);
    assert!(app.commands.is_empty());
    app.finish(cx);
    let (output, _input) = terminal::attach(&app, cx);
    click(cx, "tool-Terminal");
    assert!(output.is_closed());
    app.finish(cx);
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn unknown_requested_id_never_creates_a_process(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    app.open(cx);
    app.finish(cx);
    terminal::show(&app, "/not-a-tab", cx);
    terminal::list(&app, vec![], cx);
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn mouse_tracking_follows_the_application_and_allows_local_selection(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    app.open(cx);
    app.finish(cx);
    click(cx, "tool-Terminal");
    let (output, input) = terminal::attach(&app, cx);
    assert!(matches!(input.try_recv(), Ok(Frame::Text(_))));
    let point = cx.debug_bounds("terminal-screen").unwrap().origin + gpui::point(px(10.), px(10.));
    cx.simulate_click(point, Default::default());
    assert!(input.is_empty());
    output
        .try_send(Frame::Binary(b"\x1b[?1000;1006h".to_vec()))
        .unwrap();
    cx.run_until_parked();
    cx.simulate_click(point, Default::default());
    assert!(matches!(input.try_recv(),Ok(Frame::Binary(data)) if data == b"\x1b[<0;1;1M"));
    assert!(matches!(input.try_recv(),Ok(Frame::Binary(data)) if data == b"\x1b[<0;1;1m"));
    cx.simulate_click(
        point,
        gpui::Modifiers {
            shift: true,
            ..Default::default()
        },
    );
    assert!(input.is_empty());
}

#[gpui::test]
fn visible_web_link_opens_only_on_an_explicit_click(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    app.open(cx);
    app.finish(cx);
    click(cx, "tool-Terminal");
    let (output, _input) = terminal::attach(&app, cx);
    output
        .try_send(Frame::Binary(b"\x1b[Hhttps://example.org/".to_vec()))
        .unwrap();
    cx.run_until_parked();
    let point = cx.debug_bounds("terminal-screen").unwrap().origin + gpui::point(px(10.), px(10.));
    cx.simulate_mouse_move(point, None, Default::default());
    assert!(cx.opened_url().is_none());
    cx.simulate_click(point, Default::default());
    assert_eq!(cx.opened_url().as_deref(), Some("https://example.org/"));
}

#[gpui::test]
fn duplicate_tab_uses_the_original_working_directory(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    app.open(cx);
    app.finish(cx);
    click(cx, "tool-Terminal");
    let (_output, input) = terminal::attach(&app, cx);
    let point = cx.debug_bounds("terminal-tab-0").unwrap().center();
    cx.simulate_mouse_move(point, None, Default::default());
    cx.simulate_mouse_down(point, gpui::MouseButton::Right, Default::default());
    cx.simulate_mouse_up(point, gpui::MouseButton::Right, Default::default());
    cx.run_until_parked();
    click(cx, "menu-item-1");
    let harness_actions::Command::Query(harness_actions::Query::CreateTerminal(create)) =
        app.commands.try_recv().unwrap()
    else {
        panic!("expected a new PTY request");
    };
    assert_eq!(create.request.session_id, "chat");
    assert_eq!(create.request.cwd, "/demo");
    assert!(!input.is_closed());
    assert!(app.commands.is_empty());
}
