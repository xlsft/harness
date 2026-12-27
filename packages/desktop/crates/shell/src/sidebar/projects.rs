//! Device-local folder bindings for the active issue workspace.

mod editor;
mod save;

use std::{collections::HashMap, path::Path};

use gpui::Context;
use harness_actions::Service;
use harness_locales::{format_tt, tt};
use harness_ui::{Menu, MenuItem, menu_item};
use harness_wire::harness::{
    agent::v1::{
        FolderProject, ListFolderProjectsRequest, SetFolderProjectRequest, SetFolderProjectResponse,
    },
    library::v1::{ListProjectsRequest, Project},
};

use crate::{Shell, panes::resource::Resource};

#[derive(Default)]
pub(crate) struct Projects {
    active: String,
    editor: Option<editor::Editor>,
    catalog: Resource<Catalog>,
    binding: Resource<SetFolderProjectResponse>,
}

#[derive(Default)]
pub(super) struct Catalog {
    projects: Vec<Registration>,
    // A project may disappear from the workspace while a device link still exists.
    orphaned: Vec<FolderProject>,
}

#[derive(Debug, PartialEq)]
pub(super) struct Registration {
    pub(super) index: usize,
    pub(super) key: String,
    pub(super) project: Project,
    pub(super) folders: Vec<FolderProject>,
}

impl Registration {
    pub(super) fn primary(&self) -> &str {
        self.folders.first().map_or("", |link| link.folder.as_str())
    }
}

impl Catalog {
    async fn load(service: Service) -> Result<Self, String> {
        let projects = service
            .list_projects(ListProjectsRequest {})
            .await?
            .projects;
        let links = service
            .list_folder_projects(ListFolderProjectsRequest {})
            .await?
            .links;
        Ok(Self::new(projects, links))
    }

    fn new(projects: Vec<Project>, links: Vec<FolderProject>) -> Self {
        let mut by_id = HashMap::<_, Vec<_>>::new();
        for link in links {
            if Path::new(&link.folder).is_absolute() {
                by_id.entry(link.project_id.clone()).or_default().push(link);
            }
        }
        let projects = projects
            .into_iter()
            .enumerate()
            .map(|(index, project)| Registration {
                index,
                key: format!("\0project:{}", project.id),
                folders: by_id.remove(&project.id).unwrap_or_default(),
                project,
            })
            .collect();
        Self {
            projects,
            orphaned: by_id.into_values().flatten().collect(),
        }
    }

    pub(super) fn registration(&self, index: usize) -> Option<&Registration> {
        self.projects.get(index)
    }

    pub(super) fn registered(&self) -> impl Iterator<Item = &Registration> {
        self.projects
            .iter()
            .filter(|entry| !entry.folders.is_empty())
    }

    pub(super) fn resolve(&self, cwd: &str, checkout: &str) -> Option<&Registration> {
        let link = self.link(cwd).or_else(|| self.link(checkout))?;
        self.registered()
            .find(|entry| entry.project.id == link.project_id)
    }

    fn link(&self, path: &str) -> Option<&FolderProject> {
        self.projects
            .iter()
            .flat_map(|entry| &entry.folders)
            .chain(&self.orphaned)
            .filter(|link| Path::new(path).starts_with(&link.folder))
            .max_by_key(|link| link.folder.len())
    }
}

pub(super) fn editor_title(existing: bool) -> &'static str {
    if existing {
        tt("issues.project.manageFolders")
    } else {
        tt("issues.project.create")
    }
}

impl Projects {
    pub(super) fn editing(&self) -> bool {
        self.editor.is_some()
    }

    pub(super) fn catalog(&self) -> Option<&Catalog> {
        self.catalog.data()
    }

    fn choices(&self, path: &str, cx: &Context<Shell>) -> Vec<MenuItem> {
        let mut rows = Vec::new();
        if let Some(error) = self.binding.error() {
            rows.push(menu_item(tt("issues.folder.linkError")).description(error.to_owned()));
        }
        let Some(catalog) = self.catalog.data() else {
            rows.push(match self.catalog.error() {
                Some(error) => menu_item(error.to_owned()),
                None => harness_ui::menu_loading(tt("common.status.loading")),
            });
            return rows;
        };
        let link = catalog.link(path);
        if catalog.projects.is_empty() {
            rows.push(menu_item(tt("issues.project.empty")));
        }
        let choice = |label: String, project_id: String| {
            let folder = path.to_owned();
            menu_item(label)
                .disabled(self.binding.loading())
                .on_click(cx.listener(move |this, _, _, cx| {
                    this.bind_project(
                        SetFolderProjectRequest {
                            folder: folder.clone(),
                            project_id: project_id.clone(),
                        },
                        cx,
                    );
                }))
        };
        for Registration { project, .. } in &catalog.projects {
            let label = match project.local.as_ref().or(project.metadata.as_ref()) {
                Some(metadata) => format!("{} · {}", metadata.ticker, metadata.name),
                None => project.id.clone(),
            };
            let mut item = choice(label, project.id.clone()).debug_id("group-link");
            if let Some(link) = link.filter(|link| link.project_id == project.id) {
                item = item.selected(true);
                if link.folder != path {
                    item = item.description(format_tt("issues.folder.inherited", &[&link.folder]));
                }
            }
            rows.push(item);
        }
        if link.is_some_and(|link| link.folder == path) {
            rows.push(
                choice(tt("common.action.unlink").into(), String::new()).debug_id("group-unlink"),
            );
        }
        rows
    }
}

impl Shell {
    pub(crate) fn restore_projects(&mut self, cx: &mut Context<Self>) {
        if self.sidebar.grouping == super::groups::Grouping::Project {
            self.refresh_projects(cx);
        }
    }

    pub(super) fn group_project_actions(
        &self,
        menu: Menu,
        path: Option<&str>,
        cx: &Context<Self>,
    ) -> Menu {
        let folder = path.map(str::to_owned);
        let menu = menu.on_open(cx.listener(move |this, _, _, cx| {
            this.sidebar.context_menu = None;
            if let Some(folder) = &folder {
                this.sidebar.projects.active.clone_from(folder);
                this.refresh_projects(cx);
            }
            cx.notify();
        }));
        let Some(path) = path else { return menu };
        if self.sidebar.projects.active != path {
            return menu;
        }
        let mut items = self.sidebar.projects.choices(path, cx).into_iter();
        let Some(first) = items.next() else {
            return menu;
        };
        menu.separator()
            .item(first.section(tt("issues.folder.project")))
            .items(items)
    }

    pub(super) fn refresh_projects(&mut self, cx: &mut Context<Self>) {
        if self.sidebar.projects.binding.loading() {
            return;
        }
        let service = self.service();
        self.sidebar.projects.catalog.refresh_then(
            cx,
            |owner| &mut owner.sidebar.projects.catalog,
            Catalog::load(service),
            |owner, _| owner.sidebar.history.invalidate(),
        );
        cx.notify();
    }

    fn bind_project(&mut self, request: SetFolderProjectRequest, cx: &mut Context<Self>) {
        if self.sidebar.projects.binding.loading() {
            return;
        }
        let service = self.service();
        self.sidebar.projects.catalog.cancel();
        self.sidebar.projects.binding.load_then(
            cx,
            |owner| &mut owner.sidebar.projects.binding,
            async move { service.set_folder_project(request).await },
            |owner, cx| owner.refresh_projects(cx),
        );
        cx.notify();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registered_groups_keep_empty_projects_and_resolve_worktrees_and_local_profiles() {
        use super::super::groups::{Grouping, Section, groups};
        use harness_wire::harness::{
            agent::v1::{SessionInfo, Worktree},
            library::v1::ProjectMetadata,
        };

        let project = |id: &str, name: &str| Project {
            id: id.into(),
            metadata: Some(ProjectMetadata {
                name: name.into(),
                ..Default::default()
            }),
            ..Default::default()
        };
        let catalog = Catalog::new(
            vec![
                project("one", "Roadmap"),
                project("two", "Planned"),
                project("three", "Skipped"),
            ],
            [("/code/a", "one"), ("/code/b", "one"), ("/future", "two")]
                .map(|(folder, id)| FolderProject {
                    folder: folder.into(),
                    project_id: id.into(),
                })
                .into(),
        );
        let local = SessionInfo {
            cwd: "/code/b/src".into(),
            ..Default::default()
        };
        let history = [
            local.clone(),
            SessionInfo {
                cwd: "/tmp/branch".into(),
                worktree: Some(Worktree {
                    repository_path: "/code/a".into(),
                    ..Default::default()
                }),
                ..Default::default()
            },
            SessionInfo {
                remote: true,
                device_name: "this computer".into(),
                ..local.clone()
            },
            SessionInfo {
                remote: true,
                ..local.clone()
            },
            SessionInfo {
                no_folder: true,
                ..local.clone()
            },
            SessionInfo {
                pinned: true,
                ..local.clone()
            },
        ];
        let pins = std::collections::HashSet::from(["\0project:one".to_owned()]);
        let sections = groups(&history, Grouping::Project, "", &pins, Some(&catalog));
        assert_eq!(sections.len(), 5);
        assert_eq!(sections[0], (Section::Pinned, vec![&history[5]]));
        assert_eq!(sections[1].0.label(), "Roadmap");
        assert_eq!(sections[1].1, [&history[0], &history[1], &history[2]]);
        assert_eq!(sections[2], (Section::Chats, vec![&history[4]]));
        assert!(sections.contains(&(Section::Folder("src"), vec![&history[3]])));
        assert!(
            sections
                .iter()
                .any(|(section, rows)| section.label() == "Planned" && rows.is_empty())
        );
        assert_eq!(
            groups(&history, Grouping::Project, "road", &pins, Some(&catalog)).len(),
            1
        );
        for mode in [Grouping::Directory, Grouping::Flat] {
            assert!(
                groups(&history, mode, "", &pins, Some(&catalog))
                    .iter()
                    .all(|(section, _)| !matches!(section, Section::Project(_)))
            );
        }
    }

    #[test]
    fn nearest_ancestor_wins_without_crossing_a_directory_boundary() {
        let catalog = Catalog::new(
            vec![Project {
                id: "/work".into(),
                ..Default::default()
            }],
            ["/work", "/work/repo"]
                .map(|folder| FolderProject {
                    folder: folder.into(),
                    project_id: folder.into(),
                })
                .into(),
        );
        assert!(catalog.resolve("/work/repo/src", "/work").is_none());
        for (path, expected) in [
            ("/work/repo", Some("/work/repo")),
            ("/work/repo/src", Some("/work/repo")),
            ("/work/repo-old", Some("/work")),
            ("/worker/repo", None),
            ("", None),
        ] {
            assert_eq!(
                catalog.link(path).map(|link| link.folder.as_str()),
                expected
            );
        }
    }
}
