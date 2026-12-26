#[path = "test/fixtures/profile.rs"]
mod profile;
#[path = "test/fixtures/replay.rs"]
pub mod replay;

use gpui::{TestAppContext, px, size};
use harness_intents::ShowActivity;
use replay::Replay;

#[gpui::test]
fn activity_links_open_only_their_own_sessions_panels(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    app.open(cx);
    app.finish(cx);
    let action = |id: &str| ShowActivity {
        session_id: id.into(),
        agents: true,
        tasks: true,
    };
    cx.dispatch_action(action("previous"));
    cx.run_until_parked();
    assert!(cx.debug_bounds("pane-host").is_none());
    cx.dispatch_action(action("chat"));
    cx.run_until_parked();
    assert!(cx.debug_bounds("pane-leaf-agents").is_some());
    assert!(cx.debug_bounds("pane-leaf-tasks").is_some());
}
