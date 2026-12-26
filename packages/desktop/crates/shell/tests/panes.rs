#[path = "test/fixtures/profile.rs"]
mod profile;
#[path = "test/fixtures/replay.rs"]
pub mod replay;

use gpui::{TestAppContext, px, size};
use replay::{Replay, click};

#[gpui::test]
fn opening_and_closing_session_tabs_restores_transcript_width(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    app.open(cx);
    app.finish(cx);
    let initial = cx.debug_bounds("session-content").unwrap();
    click(cx, "tool-Tasks");
    assert_eq!(cx.debug_bounds("pane-host").unwrap().size.width, px(600.));
    assert_eq!(cx.debug_bounds("pane-resize").unwrap().size.width, px(6.));
    click(cx, "tool-Files");
    assert_eq!(cx.debug_bounds("pane-host").unwrap().size.width, px(640.));
    click(cx, "pane-tab-tasks");
    assert_eq!(cx.debug_bounds("pane-host").unwrap().size.width, px(600.));
    click(cx, "tool-Tasks");
    assert_eq!(cx.debug_bounds("pane-host").unwrap().size.width, px(640.));
    click(cx, "tool-Files");
    assert_eq!(cx.debug_bounds("session-content").unwrap(), initial);
}
