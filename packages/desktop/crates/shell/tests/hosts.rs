#[path = "test/fixtures/profile.rs"]
mod profile;
#[path = "test/fixtures/replay.rs"]
pub mod replay;

use gpui::{TestAppContext, px, size};
use harness_actions::{Command, Query, StreamQuery};
use harness_links::DeepLink;
use replay::{Replay, click};

#[gpui::test]
fn the_environment_control_opens_local_host_and_cloud_sources_and_cancels_on_switch(
    cx: &mut TestAppContext,
) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    cx.run_until_parked();
    click(cx, "composer-environment");
    let mut hosts = None;
    let mut instances = None;
    while let Ok(command) = app.commands.try_recv() {
        match command {
            Command::Query(Query::ListSshHosts(call)) => hosts = Some(call.reply),
            Command::Stream(StreamQuery::WatchInstances(call)) => instances = Some(call.reply),
            _ => panic!("opening the selector should only read environment sources"),
        }
    }
    let hosts = hosts.expect("saved hosts request");
    let instances = instances.expect("cloud subscription");
    assert!(!hosts.is_closed() && !instances.is_closed());
    app.switch_host(Some("remote"), cx);
    assert!(hosts.is_closed() && instances.is_closed());
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn switching_hosts_clears_linked_paths_and_drafts_before_submit(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    app.shell.update_in(cx, |shell, window, cx| {
        shell.open_link(
            DeepLink::New {
                prompt: "only on this computer".into(),
                folder: "/local/project".into(),
                folder_dropped: false,
            },
            window,
            cx,
        )
    });
    cx.run_until_parked();
    assert!(cx.debug_bounds("start-environment").is_some());
    app.switch_host(Some("cloud:demo"), cx);
    cx.simulate_keystrokes("enter");
    assert!(app.commands.is_empty());
    cx.simulate_keystrokes("o k enter");
    assert!(
        matches!(app.commands.try_recv(), Ok(Command::Create(request)) if request.cwd.is_empty())
    );
}

#[gpui::test]
fn a_matching_session_id_on_another_host_never_inherits_the_local_draft(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    app.open(cx);
    app.finish(cx);
    cx.simulate_keystrokes("l o c a l");
    app.switch_host(Some("remote"), cx);
    app.open(cx);
    app.finish(cx);
    cx.simulate_keystrokes("enter");
    assert!(app.commands.is_empty());
}
