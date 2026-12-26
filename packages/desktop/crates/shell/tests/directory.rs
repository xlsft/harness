#[path = "test/fixtures/profile.rs"]
mod profile;
#[path = "test/fixtures/replay.rs"]
pub mod replay;

use gpui::{TestAppContext, px, size};
use harness_actions::{Command, Query};
use harness_wire::harness::agent::v1::{DirectoryEntry, ListDirectoryResponse};
use replay::{Replay, click};

#[gpui::test]
fn remote_picker_uses_server_paths_and_cancels_listing_on_return_to_local(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    app.switch_host(Some("remote"), cx);
    click(cx, "start-picker");
    let Ok(Command::Query(Query::ListDirectory(home))) = app.commands.try_recv() else {
        panic!("list home on agent")
    };
    assert!(home.request.path.is_empty());
    home.reply
        .try_send(Ok(ListDirectoryResponse {
            path: "/srv/work".into(),
            entries: vec![DirectoryEntry {
                name: "project".into(),
                git_repository: true,
            }],
            ..Default::default()
        }))
        .unwrap();
    cx.run_until_parked();
    click(cx, "remote-directory-0");
    let Ok(Command::Query(Query::ListDirectory(sub))) = app.commands.try_recv() else {
        panic!("list child on agent")
    };
    assert_eq!(sub.request.path, "/srv/work/project");
    app.switch_host(None, cx);
    assert!(sub.reply.is_closed());
    cx.simulate_keystrokes("o k enter");
    assert!(
        matches!(app.commands.try_recv(), Ok(Command::Create(request)) if request.cwd.is_empty())
    );
}

#[gpui::test]
fn accepting_the_agent_directory_applies_the_resolved_path_to_the_new_session(
    cx: &mut TestAppContext,
) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    app.switch_host(Some("cloud:demo"), cx);
    click(cx, "start-picker");
    let Ok(Command::Query(Query::ListDirectory(home))) = app.commands.try_recv() else {
        panic!("expected agent folder listing")
    };
    home.reply
        .try_send(Ok(ListDirectoryResponse {
            path: "/cloud/project".into(),
            ..Default::default()
        }))
        .unwrap();
    cx.run_until_parked();
    click(cx, "remote-select-directory");
    cx.simulate_keystrokes("o k enter");
    assert!(
        matches!(app.commands.try_recv(), Ok(Command::Create(request)) if request.cwd == "/cloud/project")
    );
}

#[gpui::test]
fn a_local_folder_link_cannot_choose_a_path_on_a_remote_machine(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    app.switch_host(Some("remote"), cx);
    app.shell.update_in(cx, |shell, window, cx| {
        shell.open_link(
            harness_links::DeepLink::New {
                prompt: "review".into(),
                folder: "/local/work".into(),
                folder_dropped: false,
            },
            window,
            cx,
        )
    });
    cx.run_until_parked();
    assert!(app.commands.is_empty());
    cx.simulate_keystrokes("enter");
    assert!(
        matches!(app.commands.try_recv(), Ok(Command::Create(request)) if request.cwd.is_empty())
    );
}
