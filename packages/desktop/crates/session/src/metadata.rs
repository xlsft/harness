use harness_wire::harness::agent::v1::{
    SessionInfo, SessionStatus, UpdateSessionRequest, session_event::Event,
};

use crate::Session;

impl Session {
    /// Start a read-only projection from a catalog entry until a subscription catches up.
    pub fn from_info(info: SessionInfo) -> Self {
        let mut session = Self::new(&info.id);
        session.replace_info(info);
        session
    }

    /// Merge the agent's normalized values for fields explicitly changed by UpdateSession.
    /// Return false if the response does not belong to the current session or no snapshot exists.
    pub fn apply_update(&mut self, request: &UpdateSessionRequest, updated: &SessionInfo) -> bool {
        if request.session_id != self.id || updated.id != self.id {
            return false;
        }
        let Some(info) = self.info.as_mut() else {
            return false;
        };
        if request.title.is_some() {
            info.title.clone_from(&updated.title);
        }
        if request.pinned.is_some() {
            info.pinned = updated.pinned;
        }
        if request.unread.is_some() {
            info.unread = updated.unread;
        }
        if request.archived.is_some() {
            info.archived = updated.archived;
        }
        if request.detach_from_parent == Some(true) {
            info.parent_session_id
                .clone_from(&updated.parent_session_id);
        }
        true
    }

    pub(super) fn replace_info(&mut self, info: SessionInfo) {
        match info.status() {
            SessionStatus::Idle | SessionStatus::Error => self.finish_turn(),
            SessionStatus::Working | SessionStatus::NeedsInput => self.running = !self.ended,
            _ => {}
        }
        self.info = Some(info);
    }

    pub(super) fn record_metadata(&mut self, event: &Event, seq: i64) {
        match event {
            Event::SessionUpdated(info) => {
                // The relay announces presence after replay. A read-only remote transcript
                // ends with a durable SessionUpdated instead of a control frame.
                let presence = self.log_id.is_empty() && info.remote && seq == 0;
                if presence || (self.log_id.is_empty() && info.remote && !info.remote_controllable)
                {
                    self.caught_up = true;
                }
                if presence && let Some(current) = self.info.as_mut() {
                    // followRelay builds presence from the original listing. Only connectivity
                    // and user flags are refreshed, so it cannot replace newer model settings.
                    current.device_online = info.device_online;
                    current.remote_controllable = info.remote_controllable;
                    current.pinned = info.pinned;
                    current.archived = info.archived;
                    current.unread = info.unread;
                    if !info.remote_controllable
                        || current.status() == SessionStatus::WaitingForConnection
                    {
                        current.status = info.status;
                    }
                    return;
                }
                // The configured model and effort come from the session. The model in a
                // TurnStarted or AssistantMessage belongs to that turn alone.
                self.replace_info(info.as_ref().clone());
            }
            Event::PermissionModeChanged(change) => {
                if let Some(info) = &mut self.info {
                    info.permission_mode = change.mode;
                }
            }
            Event::UsageLimit(limit) => {
                if let Some(info) = &mut self.info {
                    info.auto_continue = limit.auto_continue;
                    info.usage_limit = Some(limit.clone());
                }
            }
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Apply, Catalog};
    use harness_wire::harness::agent::v1::{
        PermissionMode, PermissionModeChanged, SessionEvent, SubscribeResponse, TurnStarted,
        UsageLimit,
    };

    fn info() -> SessionInfo {
        SessionInfo {
            id: "s".into(),
            model: "selected".into(),
            effort: "high".into(),
            permission_mode: PermissionMode::Plan.into(),
            ..Default::default()
        }
    }

    fn frame(seq: i64, event: Event) -> SessionEvent {
        SessionEvent {
            session_id: "s".into(),
            seq,
            event: Some(event),
            ..Default::default()
        }
    }

    #[test]
    fn catalog_metadata_does_not_claim_subscription_readiness() {
        let session = Session::from_info(info());
        assert_eq!(session.id(), "s");
        assert_eq!(session.info(), Some(&info()));
        assert!(!session.caught_up());
        assert!(!session.writable());
    }

    #[test]
    fn authoritative_snapshot_wins_over_replay_and_live_options_reach_the_catalog() {
        let mut session = Session::new("s");
        let mut catalog = Catalog::default();
        session.apply(SubscribeResponse {
            log_id: "log".into(),
            ..Default::default()
        });
        session.record(frame(1, Event::SessionUpdated(Box::new(info()))));
        session.record(frame(
            2,
            Event::PermissionModeChanged(PermissionModeChanged {
                mode: PermissionMode::Auto.into(),
            }),
        ));
        assert!(!catalog.observe(&session));
        let live = SessionInfo {
            model: "live".into(),
            effort: "medium".into(),
            ..info()
        };
        session.apply(SubscribeResponse {
            log_id: "log".into(),
            session: Some(live.clone()),
            ..Default::default()
        });
        assert!(catalog.observe(&session));
        assert_eq!(catalog.get("s"), Some(&live));
        session.record(frame(
            3,
            Event::TurnStarted(TurnStarted {
                model: "turn-only".into(),
                ..Default::default()
            }),
        ));
        session.record(frame(
            4,
            Event::PermissionModeChanged(PermissionModeChanged { mode: 91 }),
        ));
        assert!(catalog.observe(&session));
        let current = catalog.get("s").unwrap();
        assert_eq!(current.model, "live");
        assert_eq!(current.permission_mode, 91);
        let changed = SessionInfo {
            model: "other".into(),
            effort: String::new(),
            ..info()
        };
        session.record(frame(5, Event::SessionUpdated(Box::new(changed.clone()))));
        assert!(catalog.observe(&session));
        assert_eq!(catalog.get("s"), Some(&changed));
        assert_eq!(
            session.record(frame(4, Event::SessionUpdated(Box::new(live)))),
            Apply::Duplicate
        );
        assert!(!catalog.observe(&session));
    }

    #[test]
    fn relay_presence_does_not_revert_the_replayed_model_or_permissions() {
        let mut session = Session::new("s");
        let live = SessionInfo {
            remote: true,
            remote_controllable: true,
            ..info()
        };
        session.record(frame(1, Event::SessionUpdated(Box::new(live))));
        assert!(!session.caught_up());
        let presence = SessionInfo {
            id: "s".into(),
            remote: true,
            remote_controllable: true,
            device_online: Some(true),
            pinned: true,
            ..Default::default()
        };
        session.record(frame(0, Event::SessionUpdated(Box::new(presence))));
        assert!(session.writable());
        let current = session.info().unwrap();
        assert_eq!(current.model, "selected");
        assert_eq!(current.effort, "high");
        assert_eq!(current.permission_mode(), PermissionMode::Plan);
        assert!(current.pinned);
        assert_eq!(current.device_online, Some(true));
    }

    #[test]
    fn a_foreign_snapshot_cannot_redirect_or_advance_the_session() {
        let mut session = Session::new("s");
        let other = SessionInfo {
            id: "other".into(),
            ..info()
        };
        assert_eq!(
            session.record(frame(1, Event::SessionUpdated(Box::new(other)))),
            Apply::Duplicate
        );
        assert_eq!(session.subscribe().after_seq, 0);
        assert!(session.info().is_none());
    }

    #[test]
    fn partial_session_response_cannot_overwrite_more_recent_stream_values() {
        let mut session = Session::new("s");
        session.record(frame(
            1,
            Event::SessionUpdated(Box::new(SessionInfo {
                title: "old".into(),
                pinned: true,
                unread: true,
                parent_session_id: "parent".into(),
                ..info()
            })),
        ));
        let limit = UsageLimit {
            auto_continue: true,
            ..Default::default()
        };
        session.record(frame(2, Event::UsageLimit(limit.clone())));
        let request = UpdateSessionRequest {
            session_id: "s".into(),
            title: Some("  new   title ".into()),
            pinned: Some(false),
            detach_from_parent: Some(false),
            ..Default::default()
        };
        let mut response = SessionInfo {
            id: "other".into(),
            title: "new title".into(),
            ..Default::default()
        };
        assert!(!session.apply_update(&request, &response));
        response.id = "s".into();
        assert!(session.apply_update(&request, &response));
        let current = session.info().unwrap();
        assert_eq!(current.title, "new title");
        assert!(!current.pinned);
        assert!(current.unread);
        assert_eq!(current.parent_session_id, "parent");
        assert_eq!(current.model, "selected");
        assert_eq!(current.usage_limit.as_ref(), Some(&limit));
        assert!(current.auto_continue);
        assert_eq!(session.events().len(), 2);
        assert_eq!(session.subscribe().after_seq, 2);
    }

    #[test]
    fn marking_read_and_detaching_are_independent_metadata_changes() {
        let mut session = Session::new("s");
        session.replace_info(SessionInfo {
            unread: true,
            pinned: true,
            parent_session_id: "parent".into(),
            ..info()
        });
        let mark = UpdateSessionRequest {
            session_id: "s".into(),
            unread: Some(false),
            ..Default::default()
        };
        assert!(session.apply_update(&mark, &info()));
        let current = session.info().unwrap();
        assert!(!current.unread);
        assert_eq!(current.parent_session_id, "parent");
        let detach = UpdateSessionRequest {
            session_id: "s".into(),
            detach_from_parent: Some(true),
            ..Default::default()
        };
        assert!(session.apply_update(&detach, &info()));
        let current = session.info().unwrap();
        assert!(current.parent_session_id.is_empty());
        assert!(current.pinned);
    }
}
