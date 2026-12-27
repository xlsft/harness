#[path = "test/fixtures/profile.rs"]
mod profile;
#[path = "test/fixtures/replay.rs"]
pub mod replay;

use gpui::{Bounds, TestAppContext, VisualTestContext, point, px, size};
use harness_input::Edit;
use harness_shell::Command;
use replay::{Replay, click};

#[track_caller]
fn assert_transition(cx: &mut VisualTestContext, previous: &'static str, current: &'static str) {
    // GPUI retains past bounds. Only mounted elements follow a fresh window center.
    let mut viewport = cx.update(|window, _| window.viewport_size());
    viewport.width += px(128.);
    cx.simulate_resize(viewport);
    cx.run_until_parked();
    let center = viewport.width / 2.;
    assert_eq!(cx.debug_bounds(current).unwrap().center().x, center);
    assert!(
        cx.debug_bounds(previous)
            .is_none_or(|bounds| bounds.center().x != center),
        "{previous} still visible after switching to {current}"
    );
}

#[gpui::test]
fn editable_and_managed_endpoints_have_the_same_form_dimensions(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    cx.run_until_parked();
    for managed in [false, true] {
        app.signed_out("https://example.test", managed, cx);
        let field = cx.debug_bounds("login-server").unwrap();
        let submit = cx.debug_bounds("login-submit").unwrap();
        assert_eq!(field.size, size(px(420.), px(36.)));
        assert_eq!(submit.size, field.size);
        assert_eq!(field.left(), submit.left());
    }
}

#[gpui::test]
fn switched_account_accepts_the_automatic_code_without_a_second_login(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    app.login_form("https://other.test", false, true, cx);
    click(cx, "login-submit");
    assert!(app.commands.is_empty());
    let uri = "https://other.test/device";
    app.verify(uri, cx);
    assert_eq!(cx.opened_url().as_deref(), Some(uri));
    assert!(app.commands.is_empty());
}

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
    let panel = cx.debug_bounds("verification").unwrap();
    let wait = cx.debug_bounds("verification-wait").unwrap();
    assert_eq!(wait.left() - panel.left(), px(17.));
    assert_eq!(panel.right() - wait.right(), px(17.));
    click(cx, "verification-open");
    assert_eq!(cx.opened_url().as_deref(), Some(uri));
    click(cx, "verification-cancel");
    assert!(matches!(app.commands.try_recv(), Ok(Command::CancelLogin)));
    app.verify("https://example.test/late", cx);
    assert_eq!(cx.opened_url().as_deref(), Some(uri));
    assert_transition(cx, "verification", "login-submit");
    click(cx, "login-submit");
    assert!(app.commands.is_empty());
    app.signed_out("https://managed.test", true, cx);
    click(cx, "login-submit");
    assert!(
        matches!(app.commands.try_recv(), Ok(Command::Login(url)) if url == "https://managed.test")
    );
}

#[gpui::test]
fn edits_during_the_code_request_survive_failure_and_retry(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    app.signed_out("https://first.test", false, cx);
    cx.simulate_keystrokes("enter");
    assert!(
        matches!(app.commands.try_recv(), Ok(Command::Login(url)) if url == "https://first.test")
    );
    cx.dispatch_action(Edit::SelectAll);
    cx.simulate_input("https://second.test");
    cx.simulate_keystrokes("enter");
    assert!(app.commands.is_empty());
    app.signed_out("https://first.test", false, cx);
    app.fail(cx);
    cx.simulate_keystrokes("enter");
    assert!(
        matches!(app.commands.try_recv(), Ok(Command::Login(url)) if url == "https://second.test")
    );
}

#[gpui::test]
fn validation_and_failed_attempts_leave_the_server_editable(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    app.signed_out("https://user@host", false, cx);
    cx.simulate_keystrokes("enter");
    assert!(app.commands.is_empty());
    assert!(cx.debug_bounds("login-error").is_some());
    for link in [
        "https://team.test/?code=fixture",
        "https://team.test/#fixture",
    ] {
        cx.dispatch_action(Edit::SelectAll);
        cx.simulate_input(link);
        cx.simulate_keystrokes("enter");
        assert!(app.commands.is_empty());
    }
    cx.dispatch_action(Edit::SelectAll);
    cx.simulate_input("  https://example.test/// ");
    cx.simulate_keystrokes("enter");
    assert!(
        matches!(app.commands.try_recv(), Ok(Command::Login(url)) if url == "https://example.test")
    );
    assert_transition(cx, "login-error", "login-submit");
    app.verify("https://example.test/device", cx);
    app.signed_out("https://example.test", false, cx);
    app.fail(cx);
    assert_transition(cx, "verification", "login-error");
    cx.simulate_keystrokes("enter");
    assert!(
        matches!(app.commands.try_recv(), Ok(Command::Login(url)) if url == "https://example.test")
    );
}

#[gpui::test]
fn startup_mark_is_centered_and_replaced_by_the_login_form(cx: &mut TestAppContext) {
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
    assert_transition(cx, "application-loading", "login-submit");
}
