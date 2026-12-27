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
    let mut checked = (false, false);
    for _ in 0..2 {
        match app.commands.try_recv().unwrap() {
            Command::Query(Query::ListSlashCommands(call)) => {
                assert_eq!(call.request.session_id, "chat");
                assert!(call.request.cwd.is_empty());
                call.reply.try_send(Ok(slash::catalog())).unwrap();
                checked.0 = true;
            }
            Command::Query(Query::ListMcpCommands(call)) => {
                assert_eq!(call.request.session_id, "chat");
                call.reply.try_send(Ok(slash::prompts())).unwrap();
                checked.1 = true;
            }
            _ => panic!("unexpected command"),
        }
    }
    assert_eq!(checked, (true, true));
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

#[gpui::test]
fn mentions_insert_the_wire_resource_without_doubling_the_at_sign(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    app.open(cx);
    app.finish(cx);
    cx.simulate_keystrokes("s e e space @");
    for _ in 0..2 {
        match app.commands.try_recv().unwrap() {
            Command::Query(Query::SuggestFiles(files)) => {
                assert_eq!(files.request.session_id, "chat");
                files.reply.try_send(Ok(slash::files())).unwrap();
            }
            Command::Query(Query::ListMcpResources(resources)) => {
                assert_eq!(resources.request.session_id, "chat");
                assert_eq!(resources.request.limit, 4);
                resources.reply.try_send(Ok(slash::resources())).unwrap();
            }
            _ => panic!("unexpected command"),
        }
    }
    cx.run_until_parked();
    cx.simulate_keystrokes("down tab x enter");
    let Command::Send(request) = app.commands.try_recv().unwrap() else {
        panic!("expected the completed message");
    };
    assert!(
        matches!(request.content[0].block.as_ref(), Some(Block::Text(text)) if text.text == "see @notes:file:///intro x")
    );
}

#[gpui::test]
fn a_command_result_arriving_before_acknowledgment_routes_once(cx: &mut TestAppContext) {
    use harness_wire::harness::agent::v1::{
        SlashCommandResult, session_event::Event, slash_command_result::Action,
    };
    let (app, cx) = Replay::start(cx);
    app.open(cx);
    app.finish(cx);
    cx.simulate_keystrokes("a enter");
    let Command::Send(sent) = app.commands.try_recv().unwrap() else {
        panic!("expected a pending send");
    };
    app.first_event(
        Event::SlashCommandResult(SlashCommandResult {
            uuid: sent.uuid,
            action: Action::OpenSession.into(),
            new_session_id: "new".into(),
            ..Default::default()
        }),
        cx,
    );
    assert!(app.commands.is_empty());
    app.acknowledge(cx);
    assert!(matches!(app.commands.try_recv(),Ok(Command::Open(id)) if id=="new"));
    app.fail(cx);
    app.list(cx);
    assert!(app.commands.is_empty());
}
