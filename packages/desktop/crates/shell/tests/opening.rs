#[path = "test/fixtures/profile.rs"]
mod profile;
#[path = "test/fixtures/replay.rs"]
pub mod replay;

use gpui::{Bounds, TestAppContext, VisualTestContext, point, px, size};
use harness_links::DeepLink;
use harness_shell::Command;
use replay::Replay;

fn expect_loading(cx: &mut VisualTestContext) {
    // GPUI retains old selector bounds. A visible control follows the new column center.
    cx.simulate_resize(size(px(1160.), px(900.)));
    cx.run_until_parked();
    for selector in ["composer", "start-card"] {
        assert!(
            cx.debug_bounds(selector)
                .is_none_or(|bounds| bounds.center().x != px(700.))
        );
    }
    assert_eq!(
        cx.debug_bounds("session-loading"),
        Some(Bounds::new(
            point(px(686.), px(401.)),
            size(px(28.), px(19.))
        ))
    );
}

#[gpui::test]
fn first_message_hides_the_draft_until_the_replay_barrier(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    cx.simulate_keystrokes("h i enter");
    assert!(matches!(app.commands.try_recv(), Ok(Command::Create(_))));
    expect_loading(cx);
    app.open(cx);
    expect_loading(cx);
    app.history(cx);
    expect_loading(cx);
    app.finish(cx);
    assert!(matches!(app.commands.try_recv(), Ok(Command::Send(_))));
    cx.simulate_resize(size(px(1440.), px(900.)));
    cx.run_until_parked();
    assert!(
        cx.debug_bounds("session-loading")
            .is_none_or(|bounds| bounds.center().x != px(840.))
    );
    assert_eq!(cx.debug_bounds("composer").unwrap().center().x, px(840.));
}

#[gpui::test]
fn rejected_open_restores_the_previous_draft_view(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    app.list(cx);
    app.shell.update_in(cx, |shell, window, cx| {
        shell.open_link(
            DeepLink::Session {
                id: "chat".into(),
                prompt: String::new(),
            },
            window,
            cx,
        );
    });
    assert!(matches!(app.commands.try_recv(), Ok(Command::Open(_))));
    expect_loading(cx);
    app.fail(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    cx.run_until_parked();
    assert!(
        cx.debug_bounds("session-loading")
            .is_none_or(|bounds| bounds.center().x != px(840.))
    );
    assert!(cx.debug_bounds("start-card").is_some());
    assert_eq!(cx.debug_bounds("composer").unwrap().center().x, px(840.));
}
