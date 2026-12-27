//! Resume only the unacknowledged steps of an explicit save attempt.

use harness_actions::Service;
use harness_locales::{format_tt, tt};
use harness_wire::harness::{
    agent::v1::{FolderProject, ListFolderProjectsRequest, SetFolderProjectRequest},
    library::v1::{
        BoardScope, CreateBoardRequest, CreateProjectRequest, ListProjectsRequest, Project,
        ProjectMetadata, ProjectScope,
    },
};

#[derive(Clone, Default)]
pub(super) struct Progress {
    pub(super) id: String,
    pub(super) saved: Vec<String>,
    pub(super) board_created: bool,
}

fn ticker(name: &str, projects: &[Project]) -> String {
    let letters: String = name
        .to_uppercase()
        .chars()
        .filter(char::is_ascii_uppercase)
        .take(6)
        .collect();
    let prefix = if letters.len() < 2 { "PR" } else { &letters };
    let mut candidate = prefix.to_owned();
    let mut suffix = 2;
    while projects.iter().any(|project| {
        project
            .metadata
            .as_ref()
            .is_some_and(|data| data.ticker == candidate)
    }) {
        candidate = format!("{prefix}{suffix}");
        suffix += 1;
    }
    candidate
}

impl Progress {
    fn changes(
        &self,
        folders: &[String],
        links: &[FolderProject],
    ) -> Result<Vec<(String, bool)>, String> {
        let current = |path: &str| {
            links
                .iter()
                .find(|link| link.folder == path)
                .map(|link| link.project_id.as_str())
        };
        let mut changes = Vec::new();
        for folder in folders.iter().filter(|path| !self.saved.contains(path)) {
            if current(folder).is_some_and(|owner| owner != self.id) {
                return Err(format_tt("issues.folder.occupied", &[folder]));
            }
            changes.push((folder.clone(), true));
        }
        for folder in self.saved.iter().filter(|path| !folders.contains(path)) {
            if current(folder) != Some(self.id.as_str()) {
                return Err(tt("issues.folder.changed").to_owned());
            }
            changes.push((folder.clone(), false));
        }
        Ok(changes)
    }

    pub(super) async fn save(
        &mut self,
        service: Service,
        name: &str,
        folders: &[String],
    ) -> Result<(), String> {
        let name = name.trim();
        if self.id.is_empty() && (name.is_empty() || folders.is_empty()) {
            return Err(tt("issues.project.nameAndFolder").to_owned());
        }
        let links = service
            .list_folder_projects(ListFolderProjectsRequest {})
            .await?
            .links;
        let changes = self.changes(folders, &links)?;
        if self.id.is_empty() {
            let projects = service
                .list_projects(ListProjectsRequest {})
                .await?
                .projects;
            let response = service
                .create_project(CreateProjectRequest {
                    scope: ProjectScope::Personal.into(),
                    metadata: Some(ProjectMetadata {
                        name: name.to_owned(),
                        ticker: ticker(name, &projects),
                        ..Default::default()
                    }),
                    ..Default::default()
                })
                .await?;
            self.id = response
                .project
                .map(|project| project.id)
                .filter(|id| !id.is_empty())
                .ok_or_else(|| tt("issues.project.missing").to_owned())?;
        }
        if !self.board_created {
            service
                .create_board(CreateBoardRequest {
                    scope: BoardScope::Personal.into(),
                    project_id: self.id.clone(),
                    name: tt("issues.board.title").to_owned(),
                    ..Default::default()
                })
                .await?;
            self.board_created = true;
        }
        for (folder, add) in changes {
            service
                .set_folder_project(SetFolderProjectRequest {
                    folder: folder.clone(),
                    project_id: if add { self.id.clone() } else { String::new() },
                })
                .await?;
            if add {
                self.saved.push(folder);
            } else {
                self.saved.retain(|path| path != &folder);
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ticker_uses_available_ascii_prefix() {
        let used = ["PR", "PR2", "APPSUI"].map(|ticker| Project {
            metadata: Some(ProjectMetadata {
                ticker: ticker.into(),
                ..Default::default()
            }),
            ..Default::default()
        });
        assert_eq!(ticker("app-suite 4", &used), "APPSUI2");
        assert_eq!(ticker("测试", &used), "PR3");
        assert_eq!(ticker("a:b", &used), "AB");
    }

    #[test]
    fn guard_both_directions_and_keep_acknowledged_changes() {
        let state = Progress {
            id: "mine".into(),
            saved: vec!["/old".into(), "/keep".into()],
            board_created: true,
        };
        let draft = ["/keep".into(), "/add".into()];
        let old = FolderProject {
            folder: "/old".into(),
            project_id: "mine".into(),
        };
        let occupied = FolderProject {
            folder: "/add".into(),
            project_id: "other".into(),
        };
        assert!(state.changes(&draft, &[]).is_err());
        assert!(state.changes(&draft, &[old.clone(), occupied]).is_err());
        assert_eq!(
            state.changes(&draft, &[old]).unwrap(),
            [("/add".into(), true), ("/old".into(), false)]
        );
    }
}
