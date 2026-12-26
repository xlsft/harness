#[path = "test/fixtures/profile.rs"]
mod profile;
#[path = "test/fixtures/replay.rs"]
pub mod replay;
#[path = "test/fixtures/slash.rs"]
mod slash;

use gpui::TestAppContext;
use harness_actions::{Command, Query};
use harness_wire::harness::llm::v1::content_block::Block;
use replay::Replay;

#[gpui::test]
fn arrows_and_enter_complete_before_submitting_a_command(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    app.open(cx);
    app.finish(cx);
    cx.simulate_keystrokes("/ m");
    let Command::Query(Query::ListSlashCommands(call)) = app.commands.try_recv().unwrap() else {
        panic!("expected a command catalog query");
    };
    assert_eq!(call.request.session_id, "chat");
    assert!(call.request.cwd.is_empty());
    call.reply.try_send(Ok(slash::catalog())).unwrap();
    cx.run_until_parked();
    cx.simulate_keystrokes("down enter");
    assert!(app.commands.is_empty());
    cx.simulate_keystrokes("a enter");
    let Command::Send(request) = app.commands.try_recv().unwrap() else {
        panic!("expected the completed prompt");
    };
    assert!(
        matches!(request.content[0].block.as_ref(), Some(Block::Text(text)) if text.text == "/move a")
    );
}

#[gpui::test]
fn escape_cancels_a_pending_catalog_and_clears_the_token(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_keystrokes("/ m");
    let Command::Query(Query::ListSlashCommands(call)) = app.commands.try_recv().unwrap() else {
        panic!("expected the folder catalog query");
    };
    assert!(call.request.session_id.is_empty());
    cx.simulate_keystrokes("escape enter");
    assert!(call.reply.is_closed());
    assert!(app.commands.is_empty());
}
