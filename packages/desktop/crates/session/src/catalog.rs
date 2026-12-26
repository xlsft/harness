use std::{
    collections::{HashMap, HashSet},
    ops::Deref,
    sync::Arc,
};

use harness_wire::harness::agent::v1::{SessionInfo, SessionStatus};

use crate::Session;

/// A connection's session list. The runtime publishes cheap, read-only snapshots
/// to windows while retaining the only writer.
#[derive(Clone, Debug, Default)]
pub struct Catalog {
    sessions: Arc<[SessionInfo]>,
    positions: Arc<HashMap<String, usize>>,
    active: Arc<HashSet<String>>,
}

impl Catalog {
    /// Keep the agent's listing order and index each generated message by ID.
    pub fn new(sessions: Vec<SessionInfo>) -> Self {
        let active = sessions
            .iter()
            .filter(|info| local_work(info))
            .map(|info| info.id.clone())
            .collect();
        Self {
            positions: Arc::new(positions(&sessions)),
            sessions: sessions.into(),
            active: Arc::new(active),
        }
    }

    /// Read the latest published metadata for one session.
    pub fn get(&self, id: &str) -> Option<&SessionInfo> {
        self.positions.get(id).map(|&index| &self.sessions[index])
    }

    /// Borrow the full listing without duplicating generated messages.
    pub fn sessions(&self) -> &[SessionInfo] {
        &self.sessions
    }

    /// Listed sub-sessions affected by archiving this session. Archived
    /// parents still link their descendants, and malformed cycles stop here.
    pub fn archive_descendants(&self, id: &str) -> Vec<&SessionInfo> {
        let mut children = HashMap::<_, Vec<_>>::new();
        for info in self.sessions() {
            children
                .entry(info.parent_session_id.as_str())
                .or_default()
                .push(info);
        }
        let mut seen = HashSet::from([id]);
        let mut pending = vec![id];
        let mut descendants = Vec::new();
        while let Some(parent) = pending.pop() {
            if let Some(group) = children.remove(parent) {
                for child in group {
                    if !seen.insert(child.id.as_str()) {
                        continue;
                    }
                    pending.push(&child.id);
                    if !child.archived {
                        descendants.push(child);
                    }
                }
            }
        }
        descendants
    }

    /// Drop an acknowledged deletion from this snapshot, preserving child
    /// activity gathered from streams and the agent's listing order.
    pub fn remove(&mut self, id: &str) -> bool {
        if !self.positions.contains_key(id) {
            return false;
        }
        self.sessions = self
            .sessions
            .iter()
            .filter(|info| info.id != id)
            .cloned()
            .collect();
        self.positions = Arc::new(positions(&self.sessions));
        self.set_active(id, false);
        true
    }

    /// Incorporate a create or resume response. Publish only on actual changes.
    pub fn upsert(&mut self, info: &SessionInfo) -> bool {
        if !self.update(info) {
            return false;
        }
        self.set_active(&info.id, local_work(info));
        true
    }

    /// Incorporate settled stream state, including background work after a turn.
    /// Replay and reconnect must not replace live metadata with historical events.
    pub fn observe(&mut self, session: &Session) -> bool {
        if !session.caught_up() && !session.ended() {
            return false;
        }
        let changed = session.info().is_some_and(|info| self.update(info));
        self.set_active(session.id(), session.has_active_work()) || changed
    }

    /// Check all known local work, letting the current stream supersede its listing.
    pub fn has_active_work(&self, current: Option<&Session>) -> bool {
        let Some(session) = current else {
            return !self.active.is_empty();
        };
        if session.has_active_work() && !self.get(session.id()).is_some_and(|info| info.remote) {
            return true;
        }
        if session.caught_up() || session.ended() {
            return self.active.iter().any(|id| id != session.id());
        }
        !self.active.is_empty()
    }

    fn update(&mut self, info: &SessionInfo) -> bool {
        if let Some(&index) = self.positions.get(&info.id) {
            if &self.sessions[index] == info {
                return false;
            }
            Arc::make_mut(&mut self.sessions)[index].clone_from(info);
        } else {
            self.sessions = std::iter::once(info)
                .chain(self.sessions.iter())
                .cloned()
                .collect();
            self.positions = Arc::new(positions(&self.sessions));
        }
        true
    }

    fn set_active(&mut self, id: &str, active: bool) -> bool {
        if self.active.contains(id) == active {
            return false;
        }
        if active {
            Arc::make_mut(&mut self.active).insert(id.to_owned())
        } else {
            Arc::make_mut(&mut self.active).remove(id)
        }
    }
}

impl Deref for Catalog {
    type Target = [SessionInfo];

    fn deref(&self) -> &Self::Target {
        &self.sessions
    }
}

fn positions(sessions: &[SessionInfo]) -> HashMap<String, usize> {
    sessions
        .iter()
        .enumerate()
        .map(|(index, info)| (info.id.clone(), index))
        .collect()
}

fn local_work(info: &SessionInfo) -> bool {
    !info.remote
        && matches!(
            info.status(),
            SessionStatus::Working | SessionStatus::NeedsInput
        )
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_wire::harness::agent::v1::{
        SessionEvent, SubscribeResponse, TaskFinished, TaskStarted, session_event::Event,
    };

    fn info(id: &str, status: SessionStatus) -> SessionInfo {
        SessionInfo {
            id: id.into(),
            status: status.into(),
            ..Default::default()
        }
    }

    #[test]
    fn a_real_update_publishes_a_new_snapshot_without_changing_prior_reads() {
        let mut catalog = Catalog::new(vec![
            info("a", SessionStatus::Idle),
            info("b", SessionStatus::Idle),
        ]);
        let snapshot = catalog.clone();
        assert!(!catalog.upsert(snapshot.get("a").unwrap()));
        assert!(Arc::ptr_eq(&catalog.sessions, &snapshot.sessions));
        let mut changed = info("a", SessionStatus::Working);
        changed.title = "live".into();
        assert!(catalog.upsert(&changed));
        assert_eq!(catalog.get("a"), Some(&changed));
        assert!(snapshot.get("a").unwrap().title.is_empty());
        assert!(!snapshot.has_active_work(None));
        assert!(catalog.upsert(&info("new", SessionStatus::Idle)));
        assert_eq!(catalog.sessions()[0].id, "new");
        assert_eq!(catalog.get("a"), Some(&changed));
        assert_eq!(catalog.get("b"), snapshot.get("b"));
    }

    #[test]
    fn local_work_survives_replay_until_an_authoritative_snapshot_arrives() {
        let mut catalog = Catalog::new(vec![
            info("a", SessionStatus::NeedsInput),
            SessionInfo {
                remote: true,
                ..info("remote", SessionStatus::Working)
            },
        ]);
        let mut session = Session::new("a");
        session.record(SessionEvent {
            session_id: "a".into(),
            seq: 1,
            event: Some(Event::SessionUpdated(Box::new(info(
                "a",
                SessionStatus::Idle,
            )))),
            ..Default::default()
        });
        assert!(!catalog.observe(&session));
        assert!(catalog.has_active_work(Some(&session)));
        assert_eq!(
            catalog.get("a").unwrap().status(),
            SessionStatus::NeedsInput
        );
        session.apply(SubscribeResponse {
            session: Some(info("a", SessionStatus::Idle)),
            ..Default::default()
        });
        assert!(!catalog.has_active_work(Some(&session)));
        assert!(catalog.observe(&session));
        assert!(!catalog.has_active_work(None));
        assert!(!catalog.observe(&session));
    }

    #[test]
    fn background_activity_changes_without_copying_the_session_list() {
        let mut catalog = Catalog::new(vec![info("a", SessionStatus::Idle)]);
        let mut session = Session::new("a");
        session.apply(SubscribeResponse {
            session: Some(info("a", SessionStatus::Idle)),
            ..Default::default()
        });
        session.record(SessionEvent {
            session_id: "a".into(),
            seq: 1,
            event: Some(Event::TaskStarted(TaskStarted {
                task_id: "task".into(),
                ..Default::default()
            })),
            ..Default::default()
        });
        assert!(catalog.observe(&session));
        let snapshot = catalog.clone();
        session.record(SessionEvent {
            session_id: "a".into(),
            seq: 2,
            event: Some(Event::TaskFinished(TaskFinished {
                task_id: "task".into(),
                ..Default::default()
            })),
            ..Default::default()
        });
        assert!(catalog.observe(&session));
        assert!(snapshot.has_active_work(None));
        assert!(!catalog.has_active_work(None));
        assert!(Arc::ptr_eq(&catalog.sessions, &snapshot.sessions));
    }

    #[test]
    fn archive_includes_nested_sessions_through_hidden_parents_once() {
        let link = |id: &str, parent: &str, archived| SessionInfo {
            id: id.into(),
            parent_session_id: parent.into(),
            archived,
            ..Default::default()
        };
        let sessions = Catalog::new(vec![
            link("a", "c", false),
            link("b", "a", true),
            link("c", "b", false),
            link("d", "other", false),
        ]);
        assert_eq!(
            sessions.archive_descendants("a"),
            [sessions.get("c").unwrap()]
        );
    }
    #[test]
    fn confirmed_deletion_preserves_old_snapshots_and_reindexes_survivors() {
        let mut catalog = Catalog::new(vec![
            info("a", SessionStatus::Working),
            info("b", SessionStatus::Idle),
        ]);
        let old = catalog.clone();
        assert!(catalog.remove("a"));
        assert!(!catalog.remove("a"));
        assert!(catalog.get("a").is_none());
        assert_eq!(catalog.get("b"), old.get("b"));
        assert!(!catalog.has_active_work(None));
        assert!(old.has_active_work(None));
        assert!(old.get("a").is_some());
    }
}
