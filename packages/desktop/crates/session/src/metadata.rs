use harness_wire::harness::agent::v1::{SessionInfo, SessionStatus, session_event::Event};

use crate::Session;

impl Session {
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
}
