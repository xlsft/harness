#[path = "test/fixtures/profile.rs"]
mod profile;
#[path = "test/fixtures/replay.rs"]
pub mod replay;

use gpui::{TestAppContext, VisualTestContext, px, size};
use replay::{Replay, click};

fn assert_pane_width(cx: &mut VisualTestContext, expected: f32) {
    let width = cx.debug_bounds("pane-host").unwrap().size.width;
    let scale = cx.update(|window, _| window.scale_factor());
    assert_eq!(width, px((expected * scale).round() / scale));
}

fn drag(cx: &mut VisualTestContext, id: &'static str, delta: f32) {
    use gpui::{MouseButton, point};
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

#[gpui::test]
fn opening_and_closing_workspace_panels_restores_transcript_width(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1800.), px(900.)));
    app.open(cx);
    app.finish(cx);
    let initial = cx.debug_bounds("session-content").unwrap();
    click(cx, "tool-Tasks");
    // At 1800 with a 240 sidebar the initial 600/1540 share spans 1559 points.
    assert_pane_width(cx, 1559. * 600. / 1540.);
    assert_eq!(cx.debug_bounds("pane-host").unwrap().top(), px(0.));
    assert_eq!(cx.debug_bounds("pane-resize").unwrap().size.width, px(9.));
    click(cx, "tool-Files");
    assert_pane_width(cx, 648.);
    for (selector, leaf) in [
        ("pane-title-tasks", "pane-leaf-tasks"),
        ("pane-title-files", "pane-leaf-files"),
    ] {
        let title = cx.debug_bounds(selector).unwrap();
        assert_eq!(title.top(), cx.debug_bounds(leaf).unwrap().top());
        assert_eq!(title.size.height, px(44.));
    }
    click(cx, "tool-Tasks");
    assert_pane_width(cx, 648.);
    click(cx, "tool-Files");
    assert_eq!(cx.debug_bounds("session-content").unwrap(), initial);
}

#[gpui::test]
fn dragging_both_dividers_changes_preferred_widths(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1800.), px(900.)));
    app.open(cx);
    app.finish(cx);
    drag(cx, "sidebar-resize", 40.);
    assert_eq!(cx.debug_bounds("sidebar").unwrap().size.width, px(280.));
    click(cx, "tool-Tasks");
    assert_pane_width(cx, 592.);
    drag(cx, "pane-resize", 80.);
    assert_pane_width(cx, 512.);
    click(cx, "tool-Tasks");
    click(cx, "tool-Tasks");
    assert_pane_width(cx, 512.);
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
    assert_pane_width(cx, 1559. * 600. / 1540.);
    // 349 available points fit an 8% pane and a 320-point session. One
    // fewer point switches to the full-width panel until the viewport grows.
    for (window, expected) in [(640., 79.), (589., 28.), (588., 588.), (589., 28.)] {
        cx.simulate_resize(size(px(window), px(900.)));
        cx.run_until_parked();
        assert_pane_width(cx, expected);
    }
    cx.simulate_resize(size(px(1800.), px(900.)));
    cx.run_until_parked();
    assert_pane_width(cx, 1559. * 600. / 1540.);
}

#[gpui::test]
fn outer_grip_follows_the_panel_and_clamps_at_both_edges(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1800.), px(900.)));
    app.open(cx);
    app.finish(cx);
    click(cx, "tool-Tasks");

    let original = cx.debug_bounds("pane-resize").unwrap();
    drag(cx, "pane-resize", 590.);
    // The 8% floor is independent of the inner column stacking threshold.
    assert_pane_width(cx, 1559. * 0.08);
    let moved = cx.debug_bounds("pane-resize").unwrap();
    assert_eq!(moved.size.width, px(9.));
    assert!(moved.left() > original.right());
    assert_eq!(
        moved.right(),
        cx.debug_bounds("pane-host").unwrap().left() + px(4.)
    );
    for position in [original.center(), moved.center()] {
        cx.simulate_mouse_move(position, None, Default::default());
        cx.run_until_parked();
        assert_eq!(cx.debug_bounds("pane-resize").unwrap(), moved);
    }

    drag(cx, "pane-resize", -1300.);
    assert_pane_width(cx, 1239.);
    drag(cx, "pane-resize", 983.);
    assert_pane_width(cx, 256.);
    cx.simulate_resize(size(px(640.), px(900.)));
    cx.run_until_parked();
    assert_pane_width(cx, 79.);
    cx.simulate_resize(size(px(1800.), px(900.)));
    cx.run_until_parked();
    assert_pane_width(cx, 256.);
}
