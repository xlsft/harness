//! Command results are transient. A stream update can precede the send acknowledgment.
use super::Shell;
use crate::{Command, panes::Pane};
use chrono::{DateTime, Utc};
use gpui::{Context, Window};
use harness_wire::harness::agent::v1::{SlashCommandResult, slash_command_result::Action};
use std::collections::VecDeque;

const FRESH_MS: i64 = 60_000;
const HISTORY: usize = 50;

#[derive(Default)]
pub(crate) struct Actions(VecDeque<(String, String)>);

impl Actions {
    fn take(
        &mut self,
        session_id: &str,
        result: &SlashCommandResult,
        timestamp: &str,
        now: i64,
    ) -> bool {
        if result.action() == Action::Unspecified || result.is_error {
            return false;
        }
        let id = if result.uuid.is_empty() {
            timestamp
        } else {
            &result.uuid
        };
        if self
            .0
            .iter()
            .any(|(session, key)| session == session_id && key == id)
        {
            return false;
        }
        let Ok(at) = DateTime::parse_from_rfc3339(timestamp) else {
            return false;
        };
        if now.abs_diff(at.timestamp_millis()) >= FRESH_MS as u64 {
            return false;
        }
        if self.0.len() == HISTORY {
            self.0.pop_front();
        }
        self.0.push_back((session_id.to_owned(), id.to_owned()));
        true
    }
}

impl Shell {
    pub(crate) fn apply_slash_action(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(session) = self.active.as_ref().and_then(|state| state.read().ok()) else {
            return;
        };
        if !session.caught_up() || self.selected.as_deref() != Some(session.id()) {
            return;
        }
        let Some((result, timestamp)) = session.latest_slash() else {
            return;
        };
        if !self.slash_actions.take(
            session.id(),
            result,
            timestamp,
            Utc::now().timestamp_millis(),
        ) {
            return;
        }
        let result = result.clone();
        drop(session);
        match result.action() {
            Action::PickModel => self.open_model_picker(cx),
            Action::PickEffort => self.open_effort_picker(cx),
            Action::OpenCustomize => self.open_pane(Pane::Extensions, window, cx),
            Action::OpenPlugins => self.open_target(Pane::Extensions, "plugins", window, cx),
            Action::OpenScheduled => self.open_pane(Pane::Scheduled, window, cx),
            Action::OpenAttempts if !result.attempt_group_id.is_empty() => {
                self.open_target(Pane::Attempts, &result.attempt_group_id, window, cx);
            }
            Action::OpenSession if !result.new_session_id.is_empty() => {
                self.navigate(Command::Open(result.new_session_id), cx);
            }
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn side_effects_are_fresh_successful_and_taken_once_per_session() {
        let timestamp = "2026-01-01T00:00:00Z";
        let now = DateTime::parse_from_rfc3339(timestamp)
            .unwrap()
            .timestamp_millis();
        let mut actions = Actions::default();
        let mut result = SlashCommandResult {
            uuid: "sent".into(),
            action: Action::PickModel.into(),
            ..Default::default()
        };
        assert!(!actions.take("first", &result, timestamp, now + FRESH_MS));
        assert!(!actions.take("first", &result, "invalid", now));
        result.is_error = true;
        assert!(!actions.take("first", &result, timestamp, now));
        result.is_error = false;
        assert!(actions.take("first", &result, timestamp, now));
        assert!(!actions.take("first", &result, timestamp, now + 1));
        assert!(actions.take("second", &result, timestamp, now));
        result.uuid.clear();
        assert!(actions.take("first", &result, timestamp, now));
        assert!(!actions.take("first", &result, timestamp, now));
    }
}
