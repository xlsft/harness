//! Session file commands shared by browser and change rows.
mod download;
pub(super) use download::download;
pub(crate) use download::save_download;
use std::path::{Component, Path};

use gpui::{App, ClipboardItem};
use harness_locales::tt;
use harness_ui::{MenuItem, menu_item};
use harness_wire::harness::agent::v1::SessionInfo;

use super::PaneContext;

fn copy(label: &'static str, value: String) -> MenuItem {
    menu_item(label).icon("copy").on_click(move |_, _, cx| {
        cx.write_to_clipboard(ClipboardItem::new_string(value.clone()));
    })
}

fn local_path(path: &str) -> bool {
    Path::new(path).is_absolute()
        && !path.starts_with("//")
        && !path.starts_with(r"\\")
        && !path.chars().any(char::is_control)
        && !Path::new(path)
            .components()
            .any(|component| component == Component::ParentDir)
}

fn mention<'a>(path: &'a str, cwd: &str) -> &'a str {
    Path::new(path)
        .strip_prefix(cwd)
        .ok()
        .and_then(|relative| relative.to_str())
        .filter(|value| !value.is_empty())
        .unwrap_or(path)
}

fn host_allowed(session_id: &str, active_host: Option<&str>, info: &SessionInfo) -> bool {
    active_host.is_none()
        && !session_id.is_empty()
        && info.id == session_id
        && !info.remote
        && !info.no_folder
}

// Menus can outlive their connection. Recheck the owning session at click time.
fn local_host(ctx: &PaneContext, cx: &App) -> bool {
    let Some(shell) = ctx.shell.upgrade() else {
        return false;
    };
    let Some(session) = &ctx.session else {
        return false;
    };
    let shell = shell.read(cx);
    if !shell
        .active
        .as_ref()
        .is_some_and(|active| std::sync::Arc::ptr_eq(active, session))
    {
        return false;
    }
    session.read().is_ok_and(|session| {
        session
            .info()
            .is_some_and(|info| host_allowed(&ctx.session_id, ctx.active_host(cx).as_deref(), info))
    })
}

pub(super) fn items(ctx: &PaneContext, path: &str, relative: &str) -> Vec<MenuItem> {
    commands(ctx, path, relative, false)
}

pub(super) fn folder_items(ctx: &PaneContext, path: &str, relative: &str) -> Vec<MenuItem> {
    commands(ctx, path, relative, true)
}

fn commands(ctx: &PaneContext, path: &str, relative: &str, directory: bool) -> Vec<MenuItem> {
    let Some(session) = ctx.session.as_ref().and_then(|session| session.read().ok()) else {
        return vec![];
    };
    let Some(info) = session
        .info()
        .filter(|info| !info.remote && info.id == ctx.session_id && !info.id.is_empty())
    else {
        return vec![];
    };
    if !local_path(path) {
        return vec![];
    }
    let mut items = Vec::new();
    let name = mention(path, &info.cwd);
    if !info.no_folder || !Path::new(name).is_absolute() {
        let ctx = ctx.clone();
        let name = name.to_owned();
        items.push(
            menu_item(tt("session.changes.file.attach")).on_click(move |_, window, cx| {
                ctx.attach(&name, window, cx);
            }),
        );
    }
    if !relative.is_empty()
        && !Path::new(relative).is_absolute()
        && (!info.no_folder || path != info.cwd)
    {
        items.push(copy(
            tt("session.changes.file.copyRelativePath"),
            relative.to_owned(),
        ));
    }
    if info.no_folder {
        return items;
    }
    items.push(copy(tt("common.action.copyPath"), path.to_owned()));
    let folder = Path::new(path).to_owned();
    let reveal = ctx.clone();
    items.push(
        menu_item(tt("common.action.revealInFinder"))
            .icon("folder")
            .on_click(move |_, _, cx| {
                if local_host(&reveal, cx) {
                    cx.reveal_path(&folder)
                }
            }),
    );
    if !directory {
        let file = Path::new(path).to_owned();
        let open = ctx.clone();
        items.push(
            menu_item(tt("files.action.defaultApp"))
                .confirm(tt("files.action.confirmOpen"))
                .on_click(move |_, _, cx| {
                    if local_host(&open, cx) {
                        cx.open_with_system(&file)
                    }
                }),
        );
    }
    items
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ssh_hosts_never_receive_local_file_commands_even_for_a_local_agent_session() {
        let mut info = SessionInfo {
            id: "session".into(),
            ..Default::default()
        };
        assert!(host_allowed("session", None, &info));
        assert!(!host_allowed("session", Some("ssh"), &info));
        assert!(!host_allowed("session", Some(""), &info));
        assert!(!host_allowed("stale", None, &info));
        info.remote = true;
        assert!(!host_allowed("session", None, &info));
        info.remote = false;
        info.no_folder = true;
        assert!(!host_allowed("session", None, &info));
    }

    #[test]
    fn mentions_only_strip_the_primary_directory() {
        assert_eq!(mention("/primary/src/file", "/primary"), "src/file");
        assert_eq!(
            mention("/primary-copy/file", "/primary"),
            "/primary-copy/file"
        );
        assert_eq!(mention("/other/file", "/primary"), "/other/file");
    }

    #[test]
    fn host_commands_refuse_untrusted_path_forms() {
        for rejected in [
            "",
            "file:///tmp/app",
            "../a",
            "//server/share",
            "/tmp/../app",
            "/tmp/x\n",
        ] {
            assert!(!local_path(rejected));
        }
    }
}
