#[path = "test/fixtures/profile.rs"]
mod profile;
#[path = "test/fixtures/replay.rs"]
pub mod replay;

use gpui::TestAppContext;
use harness_input::Edit;
use harness_shell::Command;
use replay::{Replay, click};

#[gpui::test]
fn starts_once_and_ignores_late_codes_after_cancel(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    app.signed_out("", false, cx);
    cx.simulate_keystrokes("enter enter");
    assert!(
        matches!(app.commands.try_recv(), Ok(Command::Login(url)) if url == "http://localhost:3737")
    );
    assert!(app.commands.is_empty());
    let uri = "https://example.test/device";
    app.verify(uri, cx);
    assert_eq!(cx.opened_url().as_deref(), Some(uri));
    click(cx, "verification-open");
    assert_eq!(cx.opened_url().as_deref(), Some(uri));
    click(cx, "verification-cancel");
    assert!(matches!(app.commands.try_recv(), Ok(Command::CancelLogin)));
    app.verify("https://example.test/late", cx);
    assert_eq!(cx.opened_url().as_deref(), Some(uri));
    assert!(cx.debug_bounds("verification").is_none());
    app.signed_out("https://managed.test", true, cx);
    click(cx, "login-submit");
    assert!(
        matches!(app.commands.try_recv(), Ok(Command::Login(url)) if url == "https://managed.test")
    );
}

#[gpui::test]
fn validation_and_failed_attempts_leave_the_server_editable(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    app.signed_out("https://user@host", false, cx);
    cx.simulate_keystrokes("enter");
    assert!(app.commands.is_empty());
    assert!(cx.debug_bounds("login-error").is_some());
    cx.dispatch_action(Edit::SelectAll);
    cx.simulate_input("  https://example.test/// ");
    cx.simulate_keystrokes("enter");
    assert!(
        matches!(app.commands.try_recv(), Ok(Command::Login(url)) if url == "https://example.test")
    );
    assert!(cx.debug_bounds("login-error").is_none());
    app.verify("https://example.test/device", cx);
    app.signed_out("https://example.test", false, cx);
    app.fail(cx);
    assert!(cx.debug_bounds("verification").is_none());
    assert!(cx.debug_bounds("login-error").is_some());
    cx.simulate_keystrokes("enter");
    assert!(
        matches!(app.commands.try_recv(), Ok(Command::Login(url)) if url == "https://example.test")
    );
}

#[gpui::test]
fn startup_mark_is_centered_and_replaced_by_the_login_form(cx: &mut TestAppContext) {
    use gpui::{Bounds, point, px, size};
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    app.connecting(cx);
    assert_eq!(
        cx.debug_bounds("application-loading"),
        Some(Bounds::new(
            point(px(684.), px(426.)),
            size(px(72.), px(48.))
        ))
    );
    assert!(cx.debug_bounds("login-submit").is_none());
    app.signed_out("", false, cx);
    assert!(cx.debug_bounds("application-loading").is_none());
    assert!(cx.debug_bounds("login-submit").is_some());
}
