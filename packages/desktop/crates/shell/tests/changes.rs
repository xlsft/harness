#[path = "test/fixtures/changes.rs"]
mod changes;
#[path = "test/fixtures/profile.rs"]
mod profile;
#[path = "test/fixtures/replay.rs"]
pub mod replay;

use changes::{PATH, bases, listing, next};
use gpui::{TestAppContext, VisualTestContext, px, size};
use harness_actions::Query;
use harness_wire::harness::agent::v1::DiffBaseKind;
use replay::{Replay, click};

fn open_large_diff(cx: &mut TestAppContext) -> (Replay, &mut VisualTestContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    app.open(cx);
    app.finish(cx);
    show_large_diff(&app, cx);
    (app, cx)
}

fn show_large_diff(app: &Replay, cx: &mut VisualTestContext) {
    click(cx, "tool-Changes");
    for _ in 0..2 {
        match next(app) {
            Query::ListDiffBases(call) => {
                assert_eq!(call.request.session_id, "chat");
                call.reply.try_send(Ok(bases())).unwrap();
            }
            Query::GetSessionDiff(call) => {
                assert_eq!(call.request.session_id, "chat");
                assert_eq!(call.request.base.unwrap().kind(), DiffBaseKind::All);
                assert!(call.request.if_none_match.is_empty());
                call.reply.try_send(Ok(listing())).unwrap();
            }
            _ => panic!("expected the base list and the session diff"),
        }
    }
    cx.run_until_parked();
    let Query::GetGitStatus(status) = next(app) else {
        panic!("missing git status")
    };
    status.reply.try_send(Ok(Default::default())).unwrap();
    cx.run_until_parked();
    assert!(app.commands.is_empty());
    click(cx, "change-row-0");
}

#[gpui::test]
fn large_changes_load_lazily_and_changing_the_base_cancels_old_reads(cx: &mut TestAppContext) {
    let (app, cx) = open_large_diff(cx);
    let Query::GetSessionFileDiff(file) = next(&app) else {
        panic!("missing patch")
    };
    assert_eq!(file.request.path, PATH);
    assert_eq!(file.request.base.unwrap().kind(), DiffBaseKind::All);
    assert!(!file.reply.is_closed());
    click(cx, "changes-compare");
    let Query::ListDiffBases(choices) = next(&app) else {
        panic!("missing updated bases")
    };
    choices.reply.try_send(Ok(bases())).unwrap();
    cx.run_until_parked();
    click(cx, "menu-item-1");
    let Query::GetSessionDiff(changed) = next(&app) else {
        panic!("missing comparison")
    };
    assert_eq!(
        changed.request.base.unwrap().kind(),
        DiffBaseKind::Uncommitted
    );
    assert!(changed.request.if_none_match.is_empty());
    assert!(file.reply.is_closed());
    assert!(app.commands.is_empty());
}

fn send_review(cx: &mut VisualTestContext) {
    cx.simulate_keystrokes(if cfg!(target_os = "macos") {
        "cmd-enter"
    } else {
        "ctrl-enter"
    });
    cx.run_until_parked();
}

#[gpui::test]
fn line_comments_use_review_messages_and_reconcile_with_the_session(cx: &mut TestAppContext) {
    use harness_wire::harness::{
        agent::v1::{UserMessage, session_event::Event},
        llm::v1::content_block::Block,
    };
    let (app, cx) = open_patch(cx);
    click(cx, "patch-comment-0");
    cx.simulate_input("Why?");
    cx.simulate_keystrokes("enter");
    assert!(app.commands.is_empty());
    cx.simulate_input("Please explain.");
    send_review(cx);
    let Query::SendUserMessage(send) = next(&app) else {
        panic!("missing comment")
    };
    assert_eq!(send.request.session_id, "chat");
    assert!(!send.request.uuid.is_empty());
    let Some(Block::Text(message)) = &send.request.content[0].block else {
        panic!("missing review text")
    };
    assert_eq!(
        message.text,
        format!(
            "Review comment on your changes:\n\n{PATH}:1\n```diff\n+let x = 1;\n```\nWhy?\nPlease explain."
        )
    );
    assert!(cx.debug_bounds("review-pending-0").is_some());
    app.event(
        1,
        Event::UserMessage(UserMessage {
            client_uuids: vec![send.request.uuid.clone()],
            content: send.request.content,
            ..Default::default()
        }),
        cx,
    );
    assert!(cx.debug_bounds("review-thread-0").is_some());
    assert!(send.reply.is_closed());
    click(cx, "review-reply-0");
    cx.simulate_input("Thanks");
    cx.simulate_keystrokes("enter");
    cx.run_until_parked();
    let Query::SendUserMessage(reply) = next(&app) else {
        panic!("missing follow-up")
    };
    assert_ne!(reply.request.uuid, send.request.uuid);
    let Some(Block::Text(message)) = &reply.request.content[0].block else {
        panic!("missing reply text")
    };
    assert!(message.text.ends_with("\nThanks"));
    assert!(app.commands.is_empty());
}

fn close_changes(cx: &mut VisualTestContext) {
    // Opening Changes at 1440 px moves its shortcut into the compact header menu.
    // GPUI's test bounds can still contain the previous frame's toolbar button.
    let split = cx.debug_bounds("session-content").unwrap().size.width;
    click(cx, "session-tools-more");
    click(cx, "session-tools-changes");
    assert!(cx.debug_bounds("session-content").unwrap().size.width > split);
}

fn open_patch(cx: &mut TestAppContext) -> (Replay, &mut VisualTestContext) {
    let (app, cx) = open_large_diff(cx);
    load_patch(&app, cx);
    (app, cx)
}

fn load_patch(app: &Replay, cx: &mut VisualTestContext) {
    let Query::GetSessionFileDiff(file) = next(app) else {
        panic!("missing patch")
    };
    file.reply.try_send(Ok(changes::patch())).unwrap();
    cx.run_until_parked();
}

#[gpui::test]
fn closing_changes_preserves_an_unconfirmed_review_until_the_session_ends(cx: &mut TestAppContext) {
    let (app, cx) = open_patch(cx);
    click(cx, "patch-comment-0");
    cx.simulate_input("Review");
    send_review(cx);
    let Query::SendUserMessage(send) = next(&app) else {
        panic!("missing review")
    };
    close_changes(cx);
    assert!(!send.reply.is_closed());
    send.reply.try_send(Err("offline".into())).unwrap();
    cx.run_until_parked();
    show_large_diff(&app, cx);
    load_patch(&app, cx);
    assert!(cx.debug_bounds("review-failed-0").is_some());
    assert!(app.commands.is_empty());

    // A host reset cancels a different in-flight request even with the pane hidden.
    click(cx, "patch-comment-0");
    cx.simulate_input("Another question");
    send_review(cx);
    let Query::SendUserMessage(second) = next(&app) else {
        panic!("missing review")
    };
    close_changes(cx);
    assert!(!second.reply.is_closed());
    app.reconnect(cx);
    assert!(second.reply.is_closed());
}

#[gpui::test]
fn clicking_a_line_number_opens_the_file_browser_in_the_same_session(cx: &mut TestAppContext) {
    let (app, cx) = open_patch(cx);
    click(cx, "patch-open-0");
    let Query::ListFileRoots(roots) = next(&app) else {
        panic!("missing file browser")
    };
    assert_eq!(roots.request.session_id, "chat");
    assert!(app.commands.is_empty());
}
