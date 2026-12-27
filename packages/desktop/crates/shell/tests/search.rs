#[path = "test/fixtures/profile.rs"]
mod profile;
#[path = "test/fixtures/replay.rs"]
pub mod replay;

use gpui::{TestAppContext, VisualTestContext, px, size};
use harness_shell::Command;
use harness_wire::harness::agent::v1::SessionInfo;
use replay::Replay;

fn toggle(cx: &mut VisualTestContext) {
    cx.simulate_keystrokes(if cfg!(target_os = "macos") {
        "cmd-f"
    } else {
        "ctrl-f"
    });
    cx.run_until_parked();
}

#[gpui::test]
fn select_a_recent_session_from_the_keyboard(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    app.catalog(
        ["alpha", "beta"]
            .map(|name| SessionInfo {
                id: name.into(),
                title: name.into(),
                ..Default::default()
            })
            .to_vec(),
        cx,
    );
    toggle(cx);
    let dialog = cx.debug_bounds("modal-dialog").expect("search palette");
    assert_eq!(dialog.size.width, px(640.));
    assert!(dialog.size.height <= px(630.));
    cx.simulate_keystrokes("down enter");
    cx.run_until_parked();
    assert!(matches!(app.commands.try_recv(),Ok(Command::Open(id)) if id=="beta"));
}

#[gpui::test]
fn selecting_the_current_session_leaves_the_page_and_preserves_history(cx: &mut TestAppContext) {
    use harness_actions::Query;

    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    app.open(cx);
    app.finish(cx);
    replay::click(cx, "shortcut-Scheduled");
    let Ok(Command::Query(Query::ListSchedules(first))) = app.commands.try_recv() else {
        panic!("expected scheduled page");
    };
    assert!(!first.reply.is_closed());
    toggle(cx);
    cx.simulate_keystrokes("enter");
    cx.run_until_parked();
    assert!(first.reply.is_closed());
    assert!(app.commands.is_empty());

    cx.simulate_keystrokes(if cfg!(target_os = "macos") {
        "cmd-["
    } else {
        "ctrl-["
    });
    cx.run_until_parked();
    assert!(matches!(
        app.commands.try_recv(),
        Ok(Command::Query(Query::ListSchedules(_)))
    ));
}

#[gpui::test]
fn search_toggles_and_escape_restores_the_composer(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_keystrokes("h");
    toggle(cx);
    toggle(cx);
    cx.simulate_keystrokes("e");
    toggle(cx);
    cx.simulate_keystrokes("right x escape");
    cx.run_until_parked();
    cx.simulate_keystrokes("i enter");
    assert!(
        matches!(app.commands.try_recv(),Ok(Command::Create(request)) if request.cwd.is_empty())
    );
    assert!(app.commands.is_empty());
    app.open(cx);
    app.finish(cx);
    let Ok(Command::Send(request)) = app.commands.try_recv() else {
        panic!("expected composer message")
    };
    let Some(harness_wire::harness::llm::v1::content_block::Block::Text(text)) =
        &request.content[0].block
    else {
        panic!("expected text")
    };
    assert_eq!(text.text, "hei");
}

#[gpui::test]
fn code_search_cancels_previous_queries_on_typing_and_dismiss(cx: &mut TestAppContext) {
    use harness_actions::Query;

    let (app, cx) = Replay::start(cx);
    app.open(cx);
    app.finish(cx);
    toggle(cx);
    cx.simulate_keystrokes("right right s");
    let Ok(Command::Query(Query::SuggestFiles(first))) = app.commands.try_recv() else {
        panic!("expected a file query");
    };
    assert_eq!(first.request.session_id, "chat");
    assert_eq!(first.request.query, "s");
    assert_eq!(first.request.limit, 50);
    cx.simulate_keystrokes("r");
    assert!(first.reply.is_closed());
    let Ok(Command::Query(Query::SuggestFiles(next))) = app.commands.try_recv() else {
        panic!("expected an updated query");
    };
    assert_eq!(next.request.query, "sr");
    cx.simulate_keystrokes("escape");
    cx.run_until_parked();
    assert!(next.reply.is_closed());
    assert!(app.commands.is_empty());
}
