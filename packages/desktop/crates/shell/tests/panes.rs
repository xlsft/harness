#[path = "test/fixtures/profile.rs"]
mod profile;
#[path = "test/fixtures/replay.rs"]
pub mod replay;

use gpui::{TestAppContext, px, size};
use replay::{Replay, click};

#[gpui::test]
fn opening_and_closing_workspace_panels_restores_transcript_width(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1800.), px(900.)));
    app.open(cx);
    app.finish(cx);
    let initial = cx.debug_bounds("session-content").unwrap();
    click(cx, "tool-Tasks");
    assert_eq!(cx.debug_bounds("pane-host").unwrap().size.width, px(600.));
    assert_eq!(cx.debug_bounds("pane-host").unwrap().top(), px(0.));
    assert_eq!(cx.debug_bounds("pane-resize").unwrap().size.width, px(9.));
    click(cx, "tool-Files");
    assert_eq!(cx.debug_bounds("pane-host").unwrap().size.width, px(640.));
    for selector in ["pane-title-tasks", "pane-title-files"] {
        let title = cx.debug_bounds(selector).unwrap();
        assert_eq!(title.top(), px(0.));
        assert_eq!(title.size.height, px(44.));
    }
    click(cx, "tool-Tasks");
    assert_eq!(cx.debug_bounds("pane-host").unwrap().size.width, px(640.));
    click(cx, "tool-Files");
    assert_eq!(cx.debug_bounds("session-content").unwrap(), initial);
}

#[gpui::test]
fn dragging_both_dividers_changes_preferred_widths(cx: &mut TestAppContext) {
    use gpui::{MouseButton, VisualTestContext, point};
    fn drag(cx: &mut VisualTestContext, id: &'static str, delta: f32) {
        let start = cx.debug_bounds(id).unwrap().center();
        let finish = start + point(px(delta), px(0.));
        let left = MouseButton::Left;
        cx.simulate_mouse_move(start, None, Default::default());
        cx.simulate_mouse_down(start, left, Default::default());
        cx.simulate_mouse_move(start + point(px(9.), px(0.)), left, Default::default());
        cx.simulate_mouse_move(finish, left, Default::default());
        cx.simulate_mouse_up(finish, left, Default::default());
        cx.run_until_parked();
    }
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1800.), px(900.)));
    app.open(cx);
    app.finish(cx);
    drag(cx, "sidebar-resize", 40.);
    assert_eq!(cx.debug_bounds("sidebar").unwrap().size.width, px(280.));
    click(cx, "tool-Tasks");
    drag(cx, "pane-resize", 80.);
    assert_eq!(cx.debug_bounds("pane-host").unwrap().size.width, px(520.));
    click(cx, "tool-Tasks");
    click(cx, "tool-Tasks");
    assert_eq!(cx.debug_bounds("pane-host").unwrap().size.width, px(520.));
}

#[gpui::test]
fn restoring_a_session_reopens_its_panels_after_the_draft_view(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1800.), px(900.)));
    app.open(cx);
    app.finish(cx);
    click(cx, "tool-Tasks");
    click(cx, "tool-Files");
    let split = cx.debug_bounds("session-content").unwrap();
    click(cx, "sidebar-new");
    assert_eq!(
        cx.debug_bounds("session-content").unwrap().size.width,
        px(790.)
    );
    app.open(cx);
    app.finish(cx);
    assert_eq!(cx.debug_bounds("session-content").unwrap(), split);
    click(cx, "tool-Files");
    assert_eq!(cx.debug_bounds("pane-host").unwrap().size.width, px(600.));
    cx.simulate_resize(size(px(640.), px(900.)));
    cx.run_until_parked();
    assert_eq!(cx.debug_bounds("pane-host").unwrap().size.width, px(640.));
    cx.simulate_resize(size(px(1800.), px(900.)));
    cx.run_until_parked();
    assert_eq!(cx.debug_bounds("pane-host").unwrap().size.width, px(600.));
}
