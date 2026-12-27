use std::collections::{BTreeMap, HashSet};

use harness_locales::tt;
use harness_wire::harness::agent::v1::SessionInfo;

use super::basename;
use super::projects::{Catalog, Registration};
use crate::navigation::title;

#[derive(Default, Clone, Copy, PartialEq, Eq)]
pub(super) enum Grouping {
    #[default]
    Directory,
    Project,
    Flat,
}

impl Grouping {
    pub(super) fn name(self) -> &'static str {
        match self {
            Self::Directory => "directory",
            Self::Project => "project",
            Self::Flat => "none",
        }
    }

    pub(super) fn from_name(value: &str) -> Self {
        match value {
            "project" => Self::Project,
            "none" => Self::Flat,
            _ => Self::default(),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) enum Section<'a> {
    Pinned,
    Project(&'a Registration),
    Chats,
    Folder(&'a str),
    Flat,
}

pub(super) fn checkout(session: &SessionInfo) -> &str {
    session
        .worktree
        .as_ref()
        .map(|tree| tree.repository_path.as_str())
        .filter(|path| !path.is_empty())
        .unwrap_or(&session.cwd)
}

impl<'a> Section<'a> {
    fn of(session: &'a SessionInfo, grouping: Grouping, catalog: Option<&'a Catalog>) -> Self {
        if session.pinned {
            return Self::Pinned;
        }
        if grouping == Grouping::Flat {
            return Self::Flat;
        }
        if session.no_folder {
            return Self::Chats;
        }
        if grouping == Grouping::Directory && !session.cwd.is_empty() {
            return Self::Folder(&session.cwd);
        }
        if (!session.remote || session.device_name == "this computer")
            && let Some(entry) =
                catalog.and_then(|projects| projects.resolve(&session.cwd, checkout(session)))
        {
            return Self::Project(entry);
        }
        Self::Folder(basename(if session.repo.is_empty() {
            checkout(session)
        } else {
            &session.repo
        }))
    }

    pub(super) fn label(self) -> &'a str {
        match self {
            Self::Pinned => tt("session.history.group.pinned"),
            Self::Chats => tt("session.history.group.chats"),
            Self::Project(entry) => {
                let project = &entry.project;
                [
                    project.metadata.as_ref().map(|data| data.name.as_str()),
                    project.local.as_ref().map(|data| data.name.as_str()),
                    project.metadata.as_ref().map(|data| data.ticker.as_str()),
                ]
                .into_iter()
                .flatten()
                .find(|value| !value.is_empty())
                .unwrap_or_else(|| basename(entry.primary()))
            }
            Self::Folder("") => tt("workspace.folder.none"),
            Self::Folder(path) => basename(path),
            Self::Flat => "",
        }
    }

    pub(super) fn key(self) -> &'a str {
        match self {
            Self::Pinned => "\0pinned",
            Self::Chats => "\0chats",
            Self::Project(entry) => &entry.key,
            Self::Folder(path) => path,
            Self::Flat => "\0flat",
        }
    }
}

pub(super) fn groups<'a>(
    sessions: &'a [SessionInfo],
    grouping: Grouping,
    search: &str,
    pins: &HashSet<String>,
    catalog: Option<&'a Catalog>,
) -> Vec<(Section<'a>, Vec<&'a SessionInfo>)> {
    let query = search.trim().to_lowercase();
    let catalog = catalog.filter(|_| grouping == Grouping::Project);
    let mut grouped = BTreeMap::new();
    if let Some(catalog) = catalog {
        for entry in catalog.registered() {
            let section = Section::Project(entry);
            if query.is_empty() || section.label().to_lowercase().contains(&query) {
                grouped.insert(section.key(), (section, Vec::new()));
            }
        }
    }
    for info in sessions {
        let section = Section::of(info, grouping, catalog);
        if info.archived
            || (!query.is_empty()
                && !title(info).to_lowercase().contains(&query)
                && !section.label().to_lowercase().contains(&query))
        {
            continue;
        }
        grouped
            .entry(section.key())
            .or_insert_with(|| (section, Vec::new()))
            .1
            .push(info);
    }
    let mut sections: Vec<_> = grouped.into_values().collect();
    for (_, items) in &mut sections {
        items.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    }
    // The first session created in a directory determines the group's place in history.
    sections.sort_by_key(|(section, items)| {
        (
            *section != Section::Pinned,
            !pins.contains(section.key()),
            *section != Section::Chats,
            std::cmp::Reverse(match section {
                Section::Project(entry) => Some(entry.project.created_at.as_str()),
                _ => items.last().map(|info| info.created_at.as_str()),
            }),
        )
    });
    sections
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_wire::harness::agent::v1::Worktree;

    #[test]
    fn directory_history_prioritizes_pins_and_chats_without_exposing_private_folders() {
        let history = [
            SessionInfo {
                archived: true,
                pinned: true,
                ..Default::default()
            },
            SessionInfo {
                cwd: "/work/example".into(),
                ..Default::default()
            },
            SessionInfo {
                cwd: "/private/chats/id".into(),
                no_folder: true,
                ..Default::default()
            },
            SessionInfo {
                cwd: "/other/example".into(),
                pinned: true,
                ..Default::default()
            },
        ];
        let visible = groups(&history, Grouping::Directory, "", &HashSet::new(), None);
        assert_eq!(
            visible,
            [
                (Section::Pinned, vec![&history[3]]),
                (Section::Chats, vec![&history[2]]),
                (Section::Folder("/work/example"), vec![&history[1]]),
            ]
        );
        let pins = HashSet::from(["/work/example".to_owned()]);
        let sections = groups(&history, Grouping::Directory, "", &pins, None);
        assert_eq!(sections[0].0, Section::Pinned);
        assert_eq!(sections[1].0, Section::Folder("/work/example"));
        assert_eq!(sections[2].0, Section::Chats);
        assert!(
            groups(
                &history,
                Grouping::Directory,
                "private",
                &HashSet::new(),
                None
            )
            .is_empty()
        );
    }

    #[test]
    fn project_groups_worktrees_and_orders_recent_sessions_within_the_project() {
        let history = [
            SessionInfo {
                cwd: "/work/example".into(),
                created_at: "2026-06-12T10:00:00Z".into(),
                ..Default::default()
            },
            SessionInfo {
                cwd: "/tmp/branch".into(),
                worktree: Some(Worktree {
                    repository_path: "/work/example".into(),
                    ..Default::default()
                }),
                created_at: "2026-06-12T11:00:00Z".into(),
                title: "Проверка".into(),
                ..Default::default()
            },
        ];
        assert_eq!(
            groups(&history, Grouping::Directory, "", &HashSet::new(), None).len(),
            2
        );
        assert_eq!(
            groups(&history, Grouping::Project, "", &HashSet::new(), None),
            [(Section::Folder("example"), vec![&history[1], &history[0]])]
        );
        assert_eq!(
            groups(
                &history,
                Grouping::Flat,
                " ПРОВЕРКА ",
                &HashSet::new(),
                None
            ),
            [(Section::Flat, vec![&history[1]])]
        );
    }
}
