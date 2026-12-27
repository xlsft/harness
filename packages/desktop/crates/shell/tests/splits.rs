#[path = "test/fixtures/profile.rs"]
mod profile;
#[path = "test/fixtures/replay.rs"]
pub mod replay;

use gpui::{MouseButton, Pixels, Point, TestAppContext, VisualTestContext, point, px, size};
use replay::{Replay, click};

fn drag(cx: &mut VisualTestContext, selector: &'static str, target: Point<Pixels>) {
    let start = cx.debug_bounds(selector).unwrap().center();
    let left = MouseButton::Left;
    cx.simulate_mouse_move(start, None, Default::default());
    cx.simulate_mouse_down(start, left, Default::default());
    cx.simulate_mouse_move(start + point(px(9.), px(0.)), left, Default::default());
    cx.simulate_mouse_move(target, left, Default::default());
    cx.simulate_mouse_up(target, left, Default::default());
    cx.run_until_parked();
}

#[gpui::test]
fn dragging_panel_headers_swaps_and_stacks_resizable_views(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1800.), px(900.)));
    app.open(cx);
    app.finish(cx);
    click(cx, "tool-Tasks");
    // The default Tasks share is narrower than two 320-point columns.
    let outer = cx.debug_bounds("pane-resize").unwrap().center();
    drag(cx, "pane-resize", outer - point(px(100.), px(0.)));
    click(cx, "tool-Files");
    let files = cx.debug_bounds("pane-leaf-files").unwrap();
    let tasks = cx.debug_bounds("pane-leaf-tasks").unwrap();
    assert!(tasks.right() <= files.left());
    let grip = cx.debug_bounds("pane-divider-1").unwrap().center();
    drag(cx, "pane-divider-1", grip + point(px(50.), px(0.)));
    assert!(cx.debug_bounds("pane-leaf-tasks").unwrap().size.width > tasks.size.width);
    let target = cx.debug_bounds("pane-leaf-files").unwrap().center();
    drag(cx, "pane-title-tasks", target);
    let tasks = cx.debug_bounds("pane-leaf-tasks").unwrap();
    assert!(cx.debug_bounds("pane-leaf-files").unwrap().right() <= tasks.left());
    drag(
        cx,
        "pane-title-files",
        point(tasks.center().x, tasks.bottom() - px(20.)),
    );
    let files = cx.debug_bounds("pane-leaf-files").unwrap();
    let tasks = cx.debug_bounds("pane-leaf-tasks").unwrap();
    assert!(tasks.bottom() <= files.top());
    assert_eq!(tasks.size.width, files.size.width);
}

#[gpui::test]
fn a_new_leaf_stacks_when_the_existing_pane_is_too_narrow(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1800.), px(900.)));
    app.open(cx);
    app.finish(cx);
    click(cx, "tool-Tasks");
    assert!(cx.debug_bounds("pane-host").unwrap().size.width < px(640.));
    click(cx, "tool-Files");
    let tasks = cx.debug_bounds("pane-leaf-tasks").unwrap();
    let files = cx.debug_bounds("pane-leaf-files").unwrap();
    assert_eq!(tasks.size.width, files.size.width);
    assert!(tasks.bottom() <= files.top());
    let grip = cx.debug_bounds("pane-divider-1").unwrap();
    assert_eq!(grip.size.height, px(9.));
    drag(cx, "pane-divider-1", grip.center() + point(px(0.), px(50.)));
    assert!(cx.debug_bounds("pane-leaf-tasks").unwrap().size.height > tasks.size.height);
}
