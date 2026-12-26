#[path = "test/fixtures/artifacts.rs"]
mod artifacts;
#[path = "test/fixtures/profile.rs"]
mod profile;
#[path = "test/fixtures/replay.rs"]
pub mod replay;

use gpui::{TestAppContext, VisualTestContext, px, size};
use harness_actions::Query;
use harness_shell::Command;
use harness_wire::harness::library::v1::{ArtifactVisibility, list_artifacts_request::Filter};
use replay::{Replay, click};

fn open_gallery(app: &Replay, cx: &mut VisualTestContext, mine: bool) {
    cx.simulate_resize(size(px(1440.), px(900.)));
    click(cx, "shortcut-Artifacts");
    let page = cx.debug_bounds("page-artifact").expect("standalone page");
    assert!(page.size.width > px(900.));
    assert!(cx.debug_bounds("pane-host").is_none());
    let Ok(Command::Query(Query::ListArtifacts(list))) = app.commands.try_recv() else {
        panic!("expected an artifact listing");
    };
    assert_eq!(list.request.filter(), Filter::All);
    assert!(list.request.session_id.is_empty());
    list.reply.try_send(Ok(artifacts::listing(mine))).unwrap();
    cx.run_until_parked();
}

fn open_menu(cx: &mut TestAppContext, mine: bool) -> (Replay, &mut VisualTestContext) {
    let (app, cx) = Replay::start(cx);
    open_gallery(&app, cx, mine);
    click(cx, "artifact-actions-report");
    (app, cx)
}

#[gpui::test]
fn copy_uses_the_owner_link_without_requesting_a_navigation_ticket(cx: &mut TestAppContext) {
    let (app, cx) = open_menu(cx, true);
    click(cx, "artifact-copy-link");
    let text = cx
        .read_from_clipboard()
        .and_then(|clipboard| clipboard.text());
    assert_eq!(
        text.as_deref(),
        Some("https://example.invalid/artifact/report")
    );
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn catalog_rename_keeps_access_and_does_not_open_the_body(cx: &mut TestAppContext) {
    let (app, cx) = open_menu(cx, true);
    click(cx, "artifact-rename");
    assert!(app.commands.is_empty());
    cx.simulate_keystrokes(if cfg!(target_os = "macos") {
        "cmd-a"
    } else {
        "ctrl-a"
    });
    cx.simulate_input("New report");
    cx.simulate_keystrokes("enter");
    cx.run_until_parked();
    let Ok(Command::Query(Query::UpdateArtifact(change))) = app.commands.try_recv() else {
        panic!("expected a single title update");
    };
    assert_eq!(change.request.id, "report");
    assert_eq!(change.request.title.as_deref(), Some("New report"));
    assert_eq!(change.request.visibility, None);
    assert_eq!(change.request.indexable, None);
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn readers_can_request_navigation_without_owner_controls(cx: &mut TestAppContext) {
    let (app, cx) = open_menu(cx, false);
    assert!(cx.debug_bounds("artifact-rename").is_none());
    assert!(cx.debug_bounds("artifact-copy-link").is_none());
    click(cx, "menu-item-0");
    let Ok(Command::Query(Query::OpenArtifact(call))) = app.commands.try_recv() else {
        panic!("expected a one-use browser navigation");
    };
    assert_eq!(call.request.id, "report");
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn publishing_requires_confirmation_and_keeps_indexing_off(cx: &mut TestAppContext) {
    let (app, cx) = open_menu(cx, true);
    click(cx, "artifact-visibility-public");
    assert!(app.commands.is_empty());
    click(cx, "artifact-visibility-public");
    let Ok(Command::Query(Query::UpdateArtifact(change))) = app.commands.try_recv() else {
        panic!("expected a single visibility update");
    };
    assert_eq!(change.request.id, "report");
    assert_eq!(
        change.request.visibility,
        Some(ArtifactVisibility::Public.into())
    );
    assert_eq!(change.request.indexable, Some(false));
    assert_eq!(change.request.title, None);
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn opening_from_a_local_session_reauthorizes_after_a_failed_browser_launch(
    cx: &mut TestAppContext,
) {
    let (app, cx) = Replay::start(cx);
    app.open(cx);
    app.finish(cx);
    open_gallery(&app, cx, true);
    click(cx, "artifact-open-report");
    let Ok(Command::Query(Query::OpenArtifact(first))) = app.commands.try_recv() else {
        panic!("expected a launch URL");
    };
    assert_eq!(first.request.id, "report");
    first.reply.try_send(Ok(artifacts::navigation())).unwrap();
    cx.run_until_parked();
    let Ok(Command::Query(Query::OpenBrowser(browser))) = app.commands.try_recv() else {
        panic!("expected the current session browser");
    };
    assert_eq!(browser.request.session_id, "chat");
    let (launch, theme) = browser.request.url.split_once("#harness-theme=").unwrap();
    assert_eq!(launch, artifacts::navigation().url);
    assert!(theme.starts_with("scheme="));
    assert!(theme.contains("&ground=%23"));
    assert!(!theme.contains("ask="));
    browser
        .reply
        .try_send(Err("browser unavailable".into()))
        .unwrap();
    cx.run_until_parked();
    let Ok(Command::Query(Query::OpenArtifact(retry))) = app.commands.try_recv() else {
        panic!("external fallback must obtain a fresh URL");
    };
    assert_eq!(retry.request.id, "report");
    assert!(app.commands.is_empty());
}
