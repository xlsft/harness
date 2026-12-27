//! Each source decides what is selectable and builds its own generated request from the live scan.

use super::{Section, Status, agent::*};
use std::collections::HashSet;

pub(super) enum Preview {
    Source(ScanImportSourceResponse),
    Claude(ScanClaudeImportResponse),
    Project(ScanProjectImportResponse),
}

pub(super) enum Request {
    Source(RunImportSourceRequest),
    Claude(RunClaudeImportRequest),
    Project(RunProjectImportRequest),
}

#[derive(Default)]
pub(super) struct Choices {
    pub ids: HashSet<String>,
    pub sections: HashSet<Section>,
    pub projects: HashSet<String>,
    pub force: bool,
    pub secrets: bool,
}

pub(super) const SECTIONS: [Section; 8] = [
    Section::Memory,
    Section::Settings,
    Section::Skills,
    Section::Agents,
    Section::Commands,
    Section::OutputStyles,
    Section::Workflows,
    Section::McpServers,
];

pub(super) fn fresh(project: &ClaudeImportProject) -> impl Iterator<Item = &ClaudeImportSession> {
    project
        .sessions
        .iter()
        .filter(|s| s.status() == Status::New)
}

pub(super) fn toggle<T: Eq + std::hash::Hash>(set: &mut HashSet<T>, key: T) {
    if !set.remove(&key) {
        set.insert(key);
    }
}

pub(super) fn toggle_all(set: &mut HashSet<String>, keys: &[String]) {
    if keys.iter().all(|key| set.contains(key)) {
        for key in keys {
            set.remove(key);
        }
    } else {
        set.extend(keys.iter().cloned());
    }
}

impl Choices {
    pub fn initial(preview: &Preview) -> Self {
        let mut choice = Self::default();
        if let Preview::Source(scan) = preview {
            choice.ids.extend(
                scan.items
                    .iter()
                    .filter(|item| item.status() == Status::New && item.kind != "session")
                    .map(|item| item.id.clone()),
            );
        }
        choice
    }

    pub fn eligible(&self, status: Status) -> bool {
        status == Status::New || (self.force && status == Status::Exists)
    }

    pub fn sensitive(&self, preview: &Preview) -> bool {
        match preview {
            Preview::Source(scan) => scan.items.iter().any(|item| {
                item.has_secrets && self.eligible(item.status()) && self.ids.contains(&item.id)
            }),
            Preview::Claude(_) => {
                self.sections.contains(&Section::Settings)
                    || self.sections.contains(&Section::McpServers)
            }
            Preview::Project(_) => false,
        }
    }

    pub fn count(&self, preview: &Preview) -> usize {
        match preview {
            Preview::Source(scan) => scan
                .items
                .iter()
                .filter(|item| self.eligible(item.status()) && self.ids.contains(&item.id))
                .count(),
            Preview::Project(scan) => scan
                .items
                .iter()
                .filter(|item| self.eligible(item.status()))
                .count(),
            Preview::Claude(scan) => {
                scan.items
                    .iter()
                    .filter(|item| {
                        self.sections.contains(&item.section()) && self.eligible(item.status())
                    })
                    .count()
                    + scan
                        .projects
                        .iter()
                        .filter(|p| self.projects.contains(&p.path))
                        .map(|p| fresh(p).count())
                        .sum::<usize>()
            }
        }
    }

    pub fn request(&self, preview: &Preview, folder: &str) -> Option<Request> {
        if self.count(preview) == 0 {
            return None;
        }
        let include_secrets = self.secrets && self.sensitive(preview);
        let force = self.force;
        match preview {
            Preview::Source(scan) => Some(Request::Source(RunImportSourceRequest {
                source_id: scan.source_id.clone(),
                folder: folder.into(),
                force,
                include_secrets,
                item_ids: scan
                    .items
                    .iter()
                    .filter(|i| self.eligible(i.status()) && self.ids.contains(&i.id))
                    .map(|i| i.id.clone())
                    .collect(),
            })),
            Preview::Claude(scan) => scan.connected.then(|| {
                Request::Claude(RunClaudeImportRequest {
                    sections: SECTIONS
                        .iter()
                        .filter(|s| self.sections.contains(s))
                        .map(|s| *s as i32)
                        .collect(),
                    project_paths: scan
                        .projects
                        .iter()
                        .filter(|p| self.projects.contains(&p.path) && fresh(p).next().is_some())
                        .map(|p| p.path.clone())
                        .collect(),
                    claude_dir: (!folder.is_empty()).then(|| folder.into()),
                    force,
                    include_secrets,
                    ..Default::default()
                })
            }),
            Preview::Project(_) => (!folder.is_empty()).then(|| {
                Request::Project(RunProjectImportRequest {
                    path: folder.into(),
                    force,
                })
            }),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sessions_and_overwrites_require_explicit_opt_in() {
        let item = |id: &str, kind: &str, status: Status| ImportSourceItem {
            id: id.into(),
            kind: kind.into(),
            status: status as i32,
            has_secrets: id == "existing",
            ..Default::default()
        };
        let preview = Preview::Source(ScanImportSourceResponse {
            items: vec![
                item("new", "agent", Status::New),
                item("history", "session", Status::New),
                item("existing", "mcp", Status::Exists),
                item("manual", "agent", Status::Manual),
            ],
            ..Default::default()
        });
        let mut selection = Choices::initial(&preview);
        assert_eq!(selection.ids, HashSet::from(["new".to_string()]));
        selection.ids.extend(["existing".into(), "manual".into()]);
        selection.secrets = true;
        let Some(Request::Source(req)) = selection.request(&preview, "") else {
            panic!()
        };
        assert_eq!(req.item_ids, ["new"]);
        assert!(!req.include_secrets);
        selection.force = true;
        let Some(Request::Source(req)) = selection.request(&preview, "/project") else {
            panic!()
        };
        assert_eq!(req.item_ids, ["new", "existing"]);
        assert!(req.include_secrets);
        assert_eq!(req.folder, "/project");
    }

    #[test]
    fn claude_requires_connection_and_visible_project_toggle_preserves_other_choices() {
        let mut scan = ScanClaudeImportResponse {
            projects: vec![ClaudeImportProject {
                path: "hidden".into(),
                sessions: vec![ClaudeImportSession {
                    status: Status::New as i32,
                    ..Default::default()
                }],
                ..Default::default()
            }],
            ..Default::default()
        };
        let mut choice = Choices::default();
        choice.projects.insert("hidden".into());
        toggle_all(&mut choice.projects, &["visible".into()]);
        toggle_all(&mut choice.projects, &["visible".into()]);
        assert!(choice.request(&Preview::Claude(scan.clone()), "").is_none());
        scan.connected = true;
        let Some(Request::Claude(req)) = choice.request(&Preview::Claude(scan), "") else {
            panic!()
        };
        assert_eq!(req.project_paths, ["hidden"]);
        assert!(req.claude_dir.is_none());
        assert!(!req.include_secrets && !req.force);
    }
}
