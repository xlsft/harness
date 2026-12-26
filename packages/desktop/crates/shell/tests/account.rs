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
fn account_settings_opens_the_settings_dialog_and_closes_the_menu(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    cx.run_until_parked();
    click(cx, "account-trigger");
    click(cx, "account-settings");
    assert!(cx.debug_bounds("modal-dialog").is_some());
    assert!(matches!(
        app.commands.try_recv(),
        Ok(Command::Query(harness_actions::Query::GetDeviceSettings(_)))
    ));
    cx.simulate_keystrokes("escape");
    cx.run_until_parked();
    // A single click must reopen the menu. GPUI retains old debug bounds across frames.
    click(cx, "account-trigger");
    click(cx, "account-usage");
    assert!(matches!(
        app.commands.try_recv(),
        Ok(Command::Query(harness_actions::Query::GetMyAccess(_)))
    ));
}

#[gpui::test]
fn settings_shortcut_preserves_the_draft_and_does_not_create_a_split(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    cx.simulate_keystrokes("h i");
    cx.simulate_keystrokes(if cfg!(target_os = "macos") {
        "cmd-,"
    } else {
        "ctrl-,"
    });
    cx.run_until_parked();
    let dialog = cx.debug_bounds("modal-dialog").expect("settings window");
    assert_eq!(dialog.size, size(px(920.), px(680.)));
    assert!(cx.debug_bounds("pane-host").is_none());
    assert!(matches!(
        app.commands.try_recv(),
        Ok(Command::Query(harness_actions::Query::GetDeviceSettings(_)))
    ));
    cx.simulate_keystrokes("escape");
    cx.run_until_parked();
    cx.simulate_keystrokes("enter");
    assert!(matches!(app.commands.try_recv(), Ok(Command::Create(_))));
    assert!(app.commands.is_empty());
}
