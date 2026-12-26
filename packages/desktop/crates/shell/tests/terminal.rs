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
