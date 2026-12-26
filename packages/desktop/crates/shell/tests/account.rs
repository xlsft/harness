#[path = "test/fixtures/profile.rs"]
mod profile;
#[path = "test/fixtures/replay.rs"]
pub mod replay;

use gpui::{TestAppContext, px, size};
use harness_shell::Command;
use replay::{Replay, click};

#[gpui::test]
fn sign_out_needs_a_second_confirmation_after_dismissal(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    cx.run_until_parked();
    let trigger = cx.debug_bounds("account-trigger").unwrap();
    click(cx, "account-trigger");
    let panel = cx.debug_bounds("menu-panel").unwrap();
    assert!(panel.bottom() <= trigger.top());
    click(cx, "account-logout");
    assert!(app.commands.is_empty());
    cx.simulate_keystrokes("escape");
    click(cx, "account-trigger");
    click(cx, "account-logout");
    assert!(app.commands.is_empty());
    click(cx, "account-logout");
    assert!(matches!(app.commands.try_recv(), Ok(Command::Logout)));
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn account_settings_opens_the_settings_pane_and_closes_the_menu(cx: &mut TestAppContext) {
    let (_app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    cx.run_until_parked();
    click(cx, "account-trigger");
    click(cx, "account-settings");
    assert!(cx.debug_bounds("menu-panel").is_none());
    assert!(cx.debug_bounds("pane-leaf-settings").is_some());
}
