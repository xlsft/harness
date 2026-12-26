#[path = "test/fixtures/profile.rs"]
mod profile;
#[path = "test/fixtures/replay.rs"]
pub mod replay;

use gpui::TestAppContext;
use harness_actions::{Command, Query};
use harness_wire::harness::llm::v1::content_block::Block;
use replay::Replay;

#[gpui::test]
fn a_shell_command_needs_submit_and_has_a_distinct_request(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    app.open(cx);
    app.finish(cx);
    cx.simulate_keystrokes("$ p w d");
    assert!(app.commands.is_empty());
    cx.simulate_keystrokes("enter enter");
    let Command::Query(Query::RunShellCommand(call)) = app.commands.try_recv().unwrap() else {
        panic!("expected shell command")
    };
    assert_eq!(call.request.session_id, "chat");
    assert_eq!(call.request.command, "pwd");
    assert!(uuid::Uuid::parse_str(&call.request.uuid).is_ok());
    assert!(app.commands.is_empty());
    call.reply.try_send(Ok(Default::default())).unwrap();
    cx.run_until_parked();
    cx.simulate_keystrokes("x enter");
    let Command::Send(request) = app.commands.try_recv().unwrap() else {
        panic!("expected ordinary message")
    };
    assert!(matches!(request.content[0].block.as_ref(),Some(Block::Text(text)) if text.text=="x"));
}

#[gpui::test]
fn escape_preserves_text_as_an_ordinary_message(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    app.open(cx);
    app.finish(cx);
    cx.simulate_keystrokes("! a escape enter");
    let Command::Send(request) = app.commands.try_recv().unwrap() else {
        panic!("expected ordinary message")
    };
    assert!(matches!(request.content[0].block.as_ref(),Some(Block::Text(text)) if text.text=="a"));
}

#[gpui::test]
fn memory_uses_the_selected_destination_in_a_user_message(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    app.open(cx);
    app.finish(cx);
    cx.simulate_keystrokes("# a b enter");
    let Command::Send(request) = app.commands.try_recv().unwrap() else {
        panic!("expected memory request")
    };
    assert!(
        matches!(request.content[0].block.as_ref(),Some(Block::Text(text)) if text.text=="# ab (save to AGENTS.md)")
    );
}

#[gpui::test]
fn linked_prompts_leave_shell_mode_and_remain_unsent(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    app.open(cx);
    app.finish(cx);
    cx.simulate_keystrokes("$ p w d");
    app.shell.update_in(cx, |this, window, cx| {
        this.open_link(
            harness_links::DeepLink::Session {
                id: "chat".into(),
                prompt: "review".into(),
            },
            window,
            cx,
        )
    });
    cx.run_until_parked();
    assert!(app.commands.is_empty());
    cx.simulate_keystrokes("enter");
    let Command::Send(request) = app.commands.try_recv().unwrap() else {
        panic!("links must not become shell input")
    };
    assert!(
        matches!(request.content[0].block.as_ref(),Some(Block::Text(text)) if text.text=="pwd\n\nreview")
    );
}
