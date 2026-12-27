#[path = "test/fixtures/profile.rs"]
mod profile;
#[path = "test/fixtures/replay.rs"]
pub mod replay;

use gpui::{TestAppContext, VisualTestContext, px, size};
use harness_actions::Query;
use harness_shell::Command;
use harness_wire::harness::{
    agent::v1::{
        FolderProject, ListFolderProjectsResponse, SessionInfo, SetFolderProjectResponse,
        UpdateSessionRequest,
    },
    library::v1::{ListProjectsResponse, Project},
};
use replay::{Replay, click};

fn choose(cx: &mut VisualTestContext, action: &'static str) {
    let row = cx.debug_bounds("session-chat").unwrap().center();
    cx.simulate_mouse_move(row, None, Default::default());
    cx.run_until_parked();
    click(cx, "session-actions-chat");
    click(cx, action);
}

fn sidebar(cx: &mut TestAppContext) -> (Replay, &mut VisualTestContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    app.list(cx);
    (app, cx)
}

fn update(app: &Replay) -> UpdateSessionRequest {
    let Ok(Command::UpdateSession(request)) = app.commands.try_recv() else {
        panic!("expected a session update without opening the row")
    };
    assert!(app.commands.is_empty());
    request
}

#[gpui::test]
fn history_action_right_click_does_not_open_the_session(cx: &mut TestAppContext) {
    let (app, cx) = sidebar(cx);
    let row = cx.debug_bounds("session-chat").unwrap().center();
    cx.simulate_mouse_down(row, gpui::MouseButton::Right, Default::default());
    cx.simulate_mouse_up(row, gpui::MouseButton::Right, Default::default());
    cx.run_until_parked();
    click(cx, "session-toggle-unread");
    assert_eq!(
        update(&app),
        UpdateSessionRequest {
            session_id: "chat".into(),
            unread: Some(true),
            ..Default::default()
        }
    );
}

#[gpui::test]
fn history_action_delete_requires_confirmation_before_dispatch(cx: &mut TestAppContext) {
    let (app, cx) = sidebar(cx);
    choose(cx, "session-delete");
    assert!(app.commands.is_empty());
    click(cx, "session-delete");
    assert!(matches!(
        app.commands.try_recv(),
        Ok(Command::DeleteSession(request)) if request.session_id == "chat"
    ));
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn history_export_saves_generated_bytes_and_accepts_dialog_cancellation(cx: &mut TestAppContext) {
    use harness_wire::harness::agent::v1::ExportFormat;

    let (app, cx) = sidebar(cx);
    for (selector, format) in [
        ("session-export-markdown", ExportFormat::Markdown),
        ("session-export-jsonl", ExportFormat::Jsonl),
    ] {
        choose(cx, selector);
        let Ok(Command::Query(Query::ExportSession(call))) = app.commands.try_recv() else {
            panic!("expected a transcript export")
        };
        assert_eq!(call.request.session_id, "chat");
        assert_eq!(call.request.format(), format);
        let response = replay::transcript_export(format);
        let expected = response.content.clone();
        call.reply.try_send(Ok(response)).unwrap();
        cx.run_until_parked();
        assert!(cx.did_prompt_for_new_path());
        let destination = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let save = format == ExportFormat::Jsonl;
        cx.simulate_new_path_selection(|_| save.then(|| destination.clone()));
        cx.run_until_parked();
        if save {
            assert_eq!(std::fs::read(&destination).unwrap(), expected);
            std::fs::remove_file(&destination).unwrap();
        } else {
            assert!(!destination.exists());
        }
        assert!(app.commands.is_empty());
    }
}

#[gpui::test]
fn history_action_fork_creates_a_session_without_sending_a_prompt(cx: &mut TestAppContext) {
    let (app, cx) = sidebar(cx);
    choose(cx, "session-fork");
    let Ok(Command::Create(request)) = app.commands.try_recv() else {
        panic!("expected a fork request")
    };
    assert!(request.fork);
    assert_eq!(request.resume_session_id, "chat");
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn pin_updates_only_the_target_and_can_be_retried_after_failure(cx: &mut TestAppContext) {
    let (app, cx) = sidebar(cx);
    let expected = UpdateSessionRequest {
        session_id: "chat".into(),
        pinned: Some(true),
        ..Default::default()
    };
    choose(cx, "session-pin");
    assert_eq!(update(&app), expected);
    click(cx, "session-chat");
    assert!(app.commands.is_empty());
    app.fail(cx);
    choose(cx, "session-pin");
    assert_eq!(update(&app), expected);
}

#[gpui::test]
fn escape_discards_an_unsubmitted_rename_and_restores_row_navigation(cx: &mut TestAppContext) {
    let (app, cx) = sidebar(cx);
    choose(cx, "session-rename-action");
    assert!(cx.debug_bounds("session-rename").is_some());
    cx.simulate_keystrokes("space enter");
    assert!(app.commands.is_empty());
    assert!(cx.debug_bounds("session-rename").is_some());
    cx.simulate_keystrokes("x escape");
    assert!(app.commands.is_empty());
    click(cx, "session-chat");
    assert!(matches!(app.commands.try_recv(), Ok(Command::Open(id)) if id == "chat"));
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn rename_keeps_edits_local_until_enter(cx: &mut TestAppContext) {
    let (app, cx) = sidebar(cx);
    choose(cx, "session-rename-action");
    cx.simulate_keystrokes("n e w space n a m e");
    assert!(app.commands.is_empty());
    cx.simulate_keystrokes("enter");
    assert_eq!(
        update(&app),
        UpdateSessionRequest {
            session_id: "chat".into(),
            title: Some("new name".into()),
            ..Default::default()
        }
    );
}

#[gpui::test]
fn archive_requires_confirmation_and_explicitly_unpins(cx: &mut TestAppContext) {
    let (app, cx) = sidebar(cx);
    choose(cx, "session-archive");
    assert!(app.commands.is_empty());
    click(cx, "session-archive");
    assert_eq!(
        update(&app),
        UpdateSessionRequest {
            session_id: "chat".into(),
            archived: Some(true),
            pinned: Some(false),
            ..Default::default()
        }
    );
}

#[gpui::test]
fn header_renames_the_active_session_with_the_sidebar_hidden(cx: &mut TestAppContext) {
    let (app, cx) = sidebar(cx);
    app.open(cx);
    app.finish(cx);
    cx.simulate_keystrokes(if cfg!(target_os = "macos") {
        "cmd-b"
    } else {
        "ctrl-b"
    });
    click(cx, "header-session-actions");
    click(cx, "session-rename-action");
    assert!(cx.debug_bounds("session-rename").unwrap().center().y < px(44.));
    cx.simulate_keystrokes("n a m e enter");
    assert_eq!(
        update(&app),
        UpdateSessionRequest {
            session_id: "chat".into(),
            title: Some("name".into()),
            ..Default::default()
        }
    );
}

#[gpui::test]
fn right_click_group_uses_its_menu_without_collapsing_or_opening(cx: &mut TestAppContext) {
    let (app, cx) = sidebar(cx);
    let target = cx.debug_bounds("heading-\0chats").unwrap().center();
    cx.simulate_mouse_down(target, gpui::MouseButton::Right, Default::default());
    cx.simulate_mouse_up(target, gpui::MouseButton::Right, Default::default());
    cx.run_until_parked();
    click(cx, "group-pin");
    assert!(
        app.shell
            .read_with(cx, |shell, _| shell.pinned_groups().contains("\0chats"))
    );
    assert!(cx.debug_bounds("session-chat").is_some());
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn group_pin_does_not_change_the_session_or_open_it(cx: &mut TestAppContext) {
    let (app, cx) = sidebar(cx);
    for expected in [true, false] {
        click(cx, "group-actions-\0chats");
        click(cx, "group-pin");
        assert_eq!(
            app.shell
                .read_with(cx, |shell, _| shell.pinned_groups().contains("\0chats")),
            expected
        );
        assert!(app.commands.is_empty());
    }
}

#[gpui::test]
fn device_group_pins_survive_identity_changes_while_disclosures_do_not(cx: &mut TestAppContext) {
    let (app, cx) = sidebar(cx);
    click(cx, "group-actions-\0chats");
    click(cx, "group-pin");
    click(cx, "heading-\0chats");
    // GPUI can retain debug bounds across frames. Give each profile a fresh row.
    let row = |id: &str| SessionInfo {
        id: id.into(),
        no_folder: true,
        ..Default::default()
    };
    app.reconnect(cx);
    app.catalog(vec![row("hidden")], cx);
    assert!(cx.debug_bounds("session-hidden").is_none());

    for (server, id, selector) in [
        ("https://team.test", "other", "session-other"),
        ("https://second.test", "second", "session-second"),
    ] {
        app.reconnect_as(server, "other@example.com", cx);
        app.catalog(vec![row(id)], cx);
        assert!(cx.debug_bounds(selector).is_some());
        assert!(
            app.shell
                .read_with(cx, |shell, _| shell.pinned_groups().contains("\0chats"))
        );
        click(cx, "heading-\0chats");
    }
    app.switch_host(Some("remote"), cx);
    app.catalog(vec![row("remote")], cx);
    assert!(cx.debug_bounds("session-remote").is_some());
    app.signed_out("https://team.test", false, cx);
    assert!(
        app.shell
            .read_with(cx, |shell, _| shell.pinned_groups().contains("\0chats"))
    );
}

#[gpui::test]
fn inherited_links_can_be_overridden_but_only_direct_links_can_be_removed(cx: &mut TestAppContext) {
    let (app, cx) = sidebar(cx);
    let cwd = "/work/example";
    app.catalog(
        vec![SessionInfo {
            id: "local".into(),
            cwd: cwd.into(),
            ..Default::default()
        }],
        cx,
    );
    assert!(app.commands.is_empty());
    for (parent, action, target) in [
        ("/work", "group-link", "project"),
        (cwd, "group-unlink", ""),
    ] {
        click(cx, "group-actions-/work/example");
        load_projects(&app, &[parent], cx);
        assert_eq!(cx.debug_bounds("group-unlink").is_some(), parent == cwd);
        click(cx, action);
        let Ok(Command::Query(Query::SetFolderProject(call))) = app.commands.try_recv() else {
            panic!("expected a binding change");
        };
        assert_eq!(call.request.folder, cwd);
        assert_eq!(call.request.project_id, target);
        call.reply
            .try_send(Ok(SetFolderProjectResponse {}))
            .unwrap();
        cx.run_until_parked();
        load_projects(&app, &[if target.is_empty() { "/work" } else { cwd }], cx);
    }
}

fn load_projects(app: &Replay, folders: &[&str], cx: &mut VisualTestContext) {
    let Ok(Command::Query(Query::ListProjects(call))) = app.commands.try_recv() else {
        panic!("expected the issue project list");
    };
    call.reply
        .try_send(Ok(ListProjectsResponse {
            projects: vec![Project {
                id: "project".into(),
                ..Default::default()
            }],
        }))
        .unwrap();
    cx.run_until_parked();
    let Ok(Command::Query(Query::ListFolderProjects(call))) = app.commands.try_recv() else {
        panic!("expected device-local links");
    };
    call.reply
        .try_send(Ok(ListFolderProjectsResponse {
            links: folders
                .iter()
                .map(|folder| FolderProject {
                    project_id: "project".into(),
                    folder: (*folder).into(),
                })
                .collect(),
        }))
        .unwrap();
    cx.run_until_parked();
}

#[gpui::test]
fn project_mode_uses_device_links_without_binding_a_registered_group_again(
    cx: &mut TestAppContext,
) {
    let (app, cx) = sidebar(cx);
    app.catalog(
        vec![SessionInfo {
            id: "local".into(),
            cwd: "/code/a".into(),
            ..Default::default()
        }],
        cx,
    );
    select_projects(cx);
    load_projects(&app, &["/code/a", "/code/b"], cx);
    assert!(cx.debug_bounds("session-local").is_some());
    click(cx, "group-actions-\0project:project");
    assert!(cx.debug_bounds("group-link").is_none());
    assert!(cx.debug_bounds("group-create").is_some());
    assert!(app.commands.is_empty());
}

fn select_projects(cx: &mut VisualTestContext) {
    let header = cx.debug_bounds("sidebar-recent").unwrap();
    // The project toggle is the middle of three 20px buttons separated by 4px.
    let project = gpui::point(header.right() - px(34.), header.center().y);
    cx.simulate_mouse_move(project, None, Default::default());
    cx.simulate_click(project, Default::default());
    cx.run_until_parked();
}

#[gpui::test]
fn reconnect_replaces_the_pending_project_catalog(cx: &mut TestAppContext) {
    let (app, cx) = sidebar(cx);
    select_projects(cx);
    let Ok(Command::Query(Query::ListProjects(old))) = app.commands.try_recv() else {
        panic!("expected a catalog read");
    };
    app.reconnect(cx);
    assert!(old.reply.is_closed());
    load_projects(&app, &["/fresh"], cx);
    click(cx, "group-actions-\0project:project");
    assert!(cx.debug_bounds("group-create").is_some());
}

fn accept_folders(app: &Replay, cx: &mut VisualTestContext) {
    let Ok(Command::Query(Query::ListFolderProjects(call))) = app.commands.try_recv() else {
        panic!("expected link conflict check");
    };
    call.reply.try_send(Ok(Default::default())).unwrap();
    cx.run_until_parked();
}

#[gpui::test]
fn retry_project_creation_does_not_recreate_the_project_or_board(cx: &mut TestAppContext) {
    use harness_wire::harness::library::v1::{BoardScope, CreateProjectResponse, ProjectScope};
    let (app, cx) = sidebar(cx);
    app.catalog(
        vec![SessionInfo {
            id: "local".into(),
            cwd: "/work/spec".into(),
            ..Default::default()
        }],
        cx,
    );
    select_projects(cx);
    load_projects(&app, &[], cx);
    click(cx, "group-actions-spec");
    load_projects(&app, &[], cx);
    click(cx, "group-project");
    cx.simulate_keystrokes("enter");
    cx.run_until_parked();
    accept_folders(&app, cx);
    let Ok(Command::Query(Query::ListProjects(call))) = app.commands.try_recv() else {
        panic!("expected ticker reservation");
    };
    call.reply.try_send(Ok(Default::default())).unwrap();
    cx.run_until_parked();
    let Ok(Command::Query(Query::CreateProject(call))) = app.commands.try_recv() else {
        panic!("expected project");
    };
    assert_eq!(call.request.scope(), ProjectScope::Personal);
    let metadata = call.request.metadata.unwrap();
    assert_eq!(metadata.name, "spec");
    assert_eq!(metadata.ticker, "SPEC");
    call.reply
        .try_send(Ok(CreateProjectResponse {
            project: Some(Project {
                id: "project".into(),
                ..Default::default()
            }),
        }))
        .unwrap();
    cx.run_until_parked();
    for failure in [true, false] {
        let Ok(Command::Query(Query::CreateBoard(call))) = app.commands.try_recv() else {
            panic!("expected board");
        };
        assert_eq!(call.request.project_id, "project");
        assert_eq!(call.request.scope(), BoardScope::Personal);
        call.reply
            .try_send(if failure {
                Err("offline".into())
            } else {
                Ok(Default::default())
            })
            .unwrap();
        cx.run_until_parked();
        if failure {
            click(cx, "save-project");
            accept_folders(&app, cx);
        }
    }
    for failure in [true, false] {
        let Ok(Command::Query(Query::SetFolderProject(call))) = app.commands.try_recv() else {
            panic!("expected binding");
        };
        assert_eq!(call.request.folder, "/work/spec");
        assert_eq!(call.request.project_id, "project");
        call.reply
            .try_send(if failure {
                Err("offline".into())
            } else {
                Ok(Default::default())
            })
            .unwrap();
        cx.run_until_parked();
        if failure {
            click(cx, "save-project");
            accept_folders(&app, cx);
        }
    }
    load_projects(&app, &["/work/spec"], cx);
    click(cx, "group-actions-\0project:project");
    click(cx, "group-project");
    click(cx, "save-project");
    let Ok(Command::Query(Query::ListFolderProjects(read))) = app.commands.try_recv() else {
        panic!("expected device read");
    };
    app.reconnect(cx);
    assert!(read.reply.is_closed());
    load_projects(&app, &[], cx);
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn dragging_a_history_group_moves_its_sessions_without_opening_or_collapsing_them(
    cx: &mut TestAppContext,
) {
    let (app, cx) = sidebar(cx);
    let sessions = || {
        ["alpha", "beta"]
            .map(|name| SessionInfo {
                id: name.into(),
                cwd: format!("/work/{name}"),
                ..Default::default()
            })
            .to_vec()
    };
    app.catalog(sessions(), cx);
    let start = cx.debug_bounds("heading-/work/beta").unwrap().center();
    let target = cx.debug_bounds("heading-/work/alpha").unwrap().center();
    assert!(start.y > target.y);
    let left = gpui::MouseButton::Left;
    cx.simulate_mouse_move(start, None, Default::default());
    cx.simulate_mouse_down(start, left, Default::default());
    cx.simulate_mouse_move(
        start - gpui::point(px(0.), px(10.)),
        Some(left),
        Default::default(),
    );
    cx.run_until_parked();
    cx.simulate_mouse_move(target, Some(left), Default::default());
    cx.run_until_parked();
    cx.simulate_mouse_up(target, left, Default::default());
    cx.run_until_parked();
    app.catalog(sessions(), cx);
    let beta = cx.debug_bounds("session-beta").unwrap();
    let alpha = cx.debug_bounds("heading-/work/alpha").unwrap();
    assert!(beta.bottom() <= alpha.top());
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn recent_session_drag_is_limited_to_siblings_and_never_opens_a_chat(cx: &mut TestAppContext) {
    let (app, cx) = sidebar(cx);
    let sessions = || {
        [("a", ""), ("b", "a"), ("c", "a"), ("d", ""), ("e", "d")]
            .into_iter()
            .enumerate()
            .map(|(i, (id, parent))| SessionInfo {
                id: id.into(),
                parent_session_id: parent.into(),
                cwd: "/project".into(),
                created_at: (5 - i).to_string(),
                ..Default::default()
            })
            .collect()
    };
    app.catalog(sessions(), cx);
    let drag = |from, to, cx: &mut VisualTestContext| {
        let start = cx.debug_bounds(from).unwrap().center();
        let target = cx.debug_bounds(to).unwrap().origin + gpui::point(px(60.), px(6.));
        let left = gpui::MouseButton::Left;
        cx.simulate_mouse_move(start, None, Default::default());
        cx.simulate_mouse_down(start, left, Default::default());
        cx.simulate_mouse_move(
            start - gpui::point(px(0.), px(10.)),
            Some(left),
            Default::default(),
        );
        cx.run_until_parked();
        cx.simulate_mouse_move(target, Some(left), Default::default());
        cx.run_until_parked();
        cx.simulate_mouse_up(target, left, Default::default());
        cx.run_until_parked();
    };
    drag("session-c", "session-e", cx);
    assert!(
        cx.debug_bounds("session-b").unwrap().top() < cx.debug_bounds("session-c").unwrap().top()
    );
    drag("session-c", "session-b", cx);
    drag("session-d", "session-a", cx);
    app.catalog(sessions(), cx);
    let order = [
        "session-d",
        "session-e",
        "session-a",
        "session-c",
        "session-b",
    ]
    .map(|id| cx.debug_bounds(id).unwrap().top());
    assert!(order.windows(2).all(|pair| pair[0] < pair[1]));
    assert!(app.commands.is_empty());
}
