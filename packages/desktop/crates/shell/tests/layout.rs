#[path = "test/fixtures/profile.rs"]
mod profile;
#[path = "test/fixtures/replay.rs"]
pub mod replay;

use gpui::{Bounds, TestAppContext, VisualTestContext, point, px, size};
use replay::Replay;

fn expect_bounds(cx: &mut VisualTestContext, controls: &[(&'static str, f32, f32, f32, f32)]) {
    for &(selector, x, y, width, height) in controls {
        assert_eq!(
            cx.debug_bounds(selector),
            Some(Bounds::new(
                point(px(x), px(y)),
                size(px(width), px(height))
            )),
            "{selector}"
        );
    }
}

// The greeting rotates, so only its center and line height are fixed.
fn expect_greeting(cx: &mut VisualTestContext, x: f32, y: f32) {
    let greeting = cx.debug_bounds("start-greeting").unwrap();
    assert_eq!(greeting.center(), point(px(x), px(y)));
    assert_eq!(greeting.size.height, px(28.));
}

#[gpui::test]
fn new_session_restores_the_saved_desktop_split(cx: &mut TestAppContext) {
    // The comparison profile uses a 296pt sidebar and three recent folders.
    let (app, cx) = Replay::configure(cx, |mut shell, _| {
        shell.restore_layout(&serde_json::from_str(r#"{"sidebar_width":296}"#).unwrap());
        shell
    });
    cx.simulate_resize(size(px(1440.), px(900.)));
    cx.run_until_parked();
    expect_bounds(
        cx,
        &[
            ("header", 0., 0., 1440., 44.),
            ("sidebar", 0., 44., 296., 856.),
            ("sidebar-new", 5., 80., 285., 28.),
            ("sidebar-recent", 14., 238., 267., 20.),
            ("sidebar-account", 0., 854., 295., 46.),
            ("session-content", 473., 44., 790., 856.),
            ("start-pet", 1010., 361., 51., 51.),
            ("start-card", 648., 411., 440., 156.),
            ("composer", 473., 814., 790., 44.),
        ],
    );
    expect_greeting(cx, 868., 321.);
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn collapsed_sidebar_keeps_the_start_screen_centered_down_to_the_tauri_minimum(
    cx: &mut TestAppContext,
) {
    let (app, cx) = Replay::configure(cx, |mut shell, _| {
        shell.restore_layout(&serde_json::from_str(r#"{"sidebar_collapsed":true}"#).unwrap());
        shell
    });
    for (width, height) in [(640., 900.), (560., 480.), (640., 900.)] {
        cx.simulate_resize(size(px(width), px(height)));
        cx.run_until_parked();
        assert_eq!(cx.debug_bounds("sidebar"), None);
        let center = width / 2.;
        let card_top = height / 2. - 39.;
        expect_bounds(
            cx,
            &[
                ("header", 0., 0., width, 44.),
                ("session-content", 20., 44., width - 40., height - 44.),
                ("start-pet", center + 142., card_top - 50., 51., 51.),
                ("start-card", center - 220., card_top, 440., 156.),
                ("composer", 20., height - 86., width - 40., 44.),
            ],
        );
        expect_greeting(cx, center, card_top - 90.);
    }
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn fresh_profile_keeps_the_desktop_sidebar_visible(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    cx.run_until_parked();
    expect_bounds(
        cx,
        &[
            ("sidebar", 0., 44., 240., 856.),
            ("session-content", 445., 44., 790., 856.),
            ("start-card", 620., 411., 440., 156.),
            ("start-pet", 982., 361., 51., 51.),
            ("composer", 445., 814., 790., 44.),
        ],
    );
    expect_greeting(cx, 840., 321.);
    cx.simulate_resize(size(px(560.), px(480.)));
    cx.run_until_parked();
    expect_bounds(
        cx,
        &[
            ("sidebar", 0., 44., 240., 436.),
            ("session-content", 260., 44., 280., 436.),
            ("composer", 260., 394., 280., 44.),
        ],
    );
    let card = cx.debug_bounds("start-card").unwrap();
    assert_eq!(card.origin.x, px(260.));
    assert_eq!(card.size, size(px(280.), px(156.)));
    assert!(card.bottom() <= cx.debug_bounds("composer").unwrap().top());
    assert!(app.commands.is_empty());
}
