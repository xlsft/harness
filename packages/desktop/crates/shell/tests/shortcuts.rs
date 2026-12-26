#[path = "test/fixtures/profile.rs"]
mod profile;
#[path = "test/fixtures/replay.rs"]
pub mod replay;

use gpui::TestAppContext;
use harness_shell::Command;
use harness_wire::harness::agent::v1::session_event::Event;
use replay::Replay;

#[gpui::test]
fn escape_interrupts_a_running_turn_only_once(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    app.open(cx);
    app.finish(cx);
    cx.simulate_keystrokes("escape");
    assert!(app.commands.is_empty());
    app.first_event(Event::TurnStarted(Default::default()), cx);
    cx.simulate_keystrokes("escape escape");
    assert!(matches!(app.commands.try_recv(),Ok(Command::Interrupt(id)) if id=="chat"));
    assert!(app.commands.is_empty());
}
