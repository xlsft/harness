//! The list retains row identities and disclosure geometry, never rendered elements.
use std::{cell::RefCell, rc::Rc};

use gpui::{ListAlignment, ListState, px};
use harness_session::Catalog;

use super::{
    Sidebar,
    group::folder,
    groups::{Grouping, Section, groups},
    tree::tree,
};

const GROUP_LIMIT: usize = 5;
const FLAT_LIMIT: usize = 50;

#[derive(Debug, PartialEq, Eq)]
pub(super) enum Row {
    Recent,
    CreateProject,
    Empty,
    Heading {
        key: String,
        pinned: bool,
        project: Option<usize>,
        folder: String,
    },
    Session {
        id: String,
        family: Rc<str>,
        depth: usize,
        folded: Option<bool>,
        first: bool,
    },
    More(String),
}

struct Snapshot {
    sessions: Catalog,
    rows: Rc<Vec<Row>>,
}

pub(super) struct History {
    pub(super) list: ListState,
    snapshot: RefCell<Option<Snapshot>>,
}

impl Default for History {
    fn default() -> Self {
        Self {
            list: ListState::new(0, ListAlignment::Top, px(112.)),
            snapshot: RefCell::default(),
        }
    }
}

impl History {
    pub(super) fn invalidate(&mut self) {
        self.snapshot.get_mut().take();
    }

    fn rows(&self, sessions: &Catalog, build: impl FnOnce() -> Vec<Row>) -> Rc<Vec<Row>> {
        // Catalog snapshots share an immutable slice. Retain it so an allocator
        // cannot reuse its address and mistake a replacement for the same list.
        let mut snapshot = self.snapshot.borrow_mut();
        if let Some(previous) = snapshot.as_ref()
            && std::ptr::eq(previous.sessions.sessions(), sessions.sessions())
        {
            return previous.rows.clone();
        }
        let rows = Rc::new(build());
        if snapshot.as_ref().is_none_or(|old| old.rows != rows) {
            let offset = self.list.logical_scroll_top();
            self.list.splice(0..self.list.item_count(), rows.len());
            self.list.scroll_to(offset);
        }
        *snapshot = Some(Snapshot {
            sessions: sessions.clone(),
            rows: rows.clone(),
        });
        rows
    }
}

impl Sidebar {
    pub(super) fn history_rows(&self, sessions: &Catalog) -> Rc<Vec<Row>> {
        self.history.rows(sessions, || {
            let mut rows = vec![Row::Recent];
            if self.grouping == Grouping::Project {
                rows.push(Row::CreateProject);
            }
            let mut groups = groups(
                sessions,
                self.grouping,
                "",
                &self.pins,
                self.projects.catalog(),
            );
            if groups.is_empty() {
                rows.push(Row::Empty);
            }
            self.order.sort(self.grouping, &self.pins, &mut groups);
            for (section, items) in groups {
                let key = section.key();
                if section != Section::Flat {
                    rows.push(Row::Heading {
                        key: key.to_owned(),
                        pinned: self.pins.contains(key),
                        project: match section {
                            Section::Project(entry) => Some(entry.index),
                            _ => None,
                        },
                        folder: folder(section, &items, self.grouping).to_owned(),
                    });
                    if section != Section::Pinned && self.closed.contains(key) {
                        continue;
                    }
                }
                let limit = if self.expanded.contains(key) || section == Section::Pinned {
                    items.len()
                } else if section == Section::Flat {
                    FLAT_LIMIT
                } else {
                    GROUP_LIMIT
                };
                let mut families = std::collections::HashMap::new();
                let (visible, more) = tree(&items, &self.folded, limit, |parent, positions| {
                    let family = self
                        .order
                        .family(self.grouping, key, parent, &items, positions);
                    families.insert(parent, family);
                });
                rows.extend(visible.into_iter().enumerate().map(|(index, entry)| {
                    Row::Session {
                        first: section == Section::Flat && index == 0,
                        id: entry.info.id.clone(),
                        family: families[if entry.depth == 0 {
                            ""
                        } else {
                            entry.info.parent_session_id.as_str()
                        }]
                        .clone(),
                        depth: entry.depth,
                        folded: entry.folded,
                    }
                }));
                if more {
                    rows.push(Row::More(key.to_owned()));
                }
            }
            rows
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_wire::harness::agent::v1::SessionInfo;

    #[test]
    fn frames_with_the_same_catalog_share_the_index_until_disclosure_changes() {
        let sessions = Catalog::new(
            (0..80)
                .map(|index| SessionInfo {
                    id: index.to_string(),
                    cwd: "/project".into(),
                    ..Default::default()
                })
                .collect(),
        );
        let mut sidebar = Sidebar::default();
        let first = sidebar.history_rows(&sessions);
        assert!(Rc::ptr_eq(&first, &sidebar.history_rows(&sessions.clone())));
        assert_eq!(first.len(), 2 + GROUP_LIMIT + 1);
        assert!(matches!(first.last(), Some(Row::More(_))));
        sidebar.expanded.insert("/project".into());
        sidebar.history.invalidate();
        assert_eq!(sidebar.history_rows(&sessions).len(), 82);
        sidebar.closed.insert("/project".into());
        sidebar.history.invalidate();
        assert_eq!(sidebar.history_rows(&sessions).len(), 2);
        assert_eq!(
            sidebar.history_rows(&Catalog::default()).as_slice(),
            [Row::Recent, Row::Empty]
        );
    }
}
