#[path = "test/fixtures/profile.rs"]
mod profile;

use gpui::{Bounds, TestAppContext, point, px, size};
use harness_shell::Shell;
use harness_workspace::Registry;
use std::sync::Arc;

#[gpui::test]
fn new_session_matches_the_desktop_layout(cx: &mut TestAppContext) {
    cx.update(harness_input::init);
    let (commands, _requests) = async_channel::bounded(1);
    let profile = profile::connected();
    let (events, updates) = async_channel::bounded(profile.len());
    let (_shell, cx) = cx.add_window_view(|window, cx| {
        Shell::new(
            commands,
            updates,
            Arc::new(Registry::default()),
            window,
            cx,
            |_, _| panic!("drawing the start screen must not resolve a file"),
        )
    });
    cx.simulate_resize(size(px(1440.), px(900.)));
    for event in profile {
        events.try_send(event).unwrap();
    }
    cx.run_until_parked();
    for (selector, x, y, width, height) in [
        ("header", 0., 0., 1440., 44.),
        ("sidebar", 0., 44., 296., 856.),
        ("sidebar-new", 5., 80., 285., 28.),
        ("sidebar-recent", 14., 238., 267., 20.),
        ("sidebar-account", 0., 854., 295., 46.),
        ("session-content", 473., 44., 790., 856.),
        ("start-pet", 1010., 361., 51., 51.),
        ("start-card", 648., 411., 440., 156.),
        ("composer", 473., 814., 790., 44.),
    ] {
        assert_eq!(
            cx.debug_bounds(selector),
            Some(Bounds::new(
                point(px(x), px(y)),
                size(px(width), px(height))
            )),
            "{selector}"
        );
    }

    // The greeting rotates, so only its center and line height are fixed.
    let greeting = cx.debug_bounds("start-greeting").unwrap();
    assert_eq!(greeting.center(), point(px(868.), px(321.)));
    assert_eq!(greeting.size.height, px(28.));

    cx.simulate_resize(size(px(640.), px(900.)));
    cx.run_until_parked();
    assert_eq!(
        cx.debug_bounds("session-content").unwrap(),
        Bounds::new(point(px(20.), px(44.)), size(px(600.), px(856.)))
    );
    assert_eq!(
        cx.debug_bounds("composer").unwrap(),
        Bounds::new(point(px(20.), px(814.)), size(px(600.), px(44.)))
    );
}
