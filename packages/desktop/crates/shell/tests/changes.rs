#[path = "test/fixtures/changes.rs"]
mod changes;
#[path = "test/fixtures/profile.rs"]
mod profile;
#[path = "test/fixtures/replay.rs"]
pub mod replay;

use changes::{PATH, bases, listing, next};
use gpui::{TestAppContext, px, size};
use harness_actions::Query;
use harness_wire::harness::agent::v1::DiffBaseKind;
use replay::{Replay, click};

#[gpui::test]
fn large_changes_load_lazily_and_changing_the_base_cancels_old_reads(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    app.open(cx);
    app.finish(cx);
    click(cx, "tool-Changes");
    for _ in 0..2 {
        match next(&app) {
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
    let Query::GetGitStatus(status) = next(&app) else {
        panic!("missing git status")
    };
    status.reply.try_send(Ok(Default::default())).unwrap();
    cx.run_until_parked();
    assert!(app.commands.is_empty());
    click(cx, "change-row-0");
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
