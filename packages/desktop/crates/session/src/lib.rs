//! Projection of one AgentService subscription, independent of transport and rendering.

mod activity;
mod catalog;
mod metadata;
mod tools;

use activity::Activity;
pub use activity::subagent_running;
pub use catalog::Catalog;

use harness_wire::harness::agent::v1::AttemptCheck;
use harness_wire::harness::agent::v1::{
    Goal, PermissionRequest, SessionEvent, SessionInfo, SimulatorActivity, SlashCommandResult,
    SubscribeRequest, SubscribeResponse, UserMessage, session_event::Event,
};
pub use tools::ToolCall;
use tools::Tools;

/// Result of applying one subscription frame.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Apply {
    /// A new event is available, including ephemeral events at a shared sequence.
    Applied,
    /// The frame was already consumed or belongs to a different session.
    Duplicate,
    /// A log announcement, authoritative snapshot or heartbeat.
    Control,
    /// Drop this stream and call [Session::subscribe] to resume at the correct cursor.
    ReplayRequired,
}

/// Owns an append-only event log and indices scoped to its log ID.
/// The service must stop the previous reader before feeding a replacement stream.
pub struct Session {
    id: String,
    log_id: String,
    cursor: i64,
    mcp_revision: u64,
    device_revision: u64,
    attempt_check: Option<usize>,
    caught_up: bool,
    info: Option<SessionInfo>,
    running: bool,
    ended: bool,
    events: Vec<SessionEvent>,
    tools: Tools,
    activity: Activity,
    pending: Vec<usize>,
    goal: Option<usize>,
    queue: Option<usize>,
    simulator: Option<usize>,
    slash: Option<usize>,
}

impl Session {
    /// Most recent test result for this attempt on the current log.
    pub fn attempt_check(&self) -> Option<&AttemptCheck> {
        match self.events[self.attempt_check?].event.as_ref()? {
            Event::AttemptChecked(check) => Some(check),
            _ => None,
        }
    }

    /// Start an empty projection for the given session on the active endpoint.
    pub fn new(id: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            log_id: String::new(),
            cursor: 0,
            mcp_revision: 0,
            device_revision: 0,
            attempt_check: None,
            caught_up: false,
            info: None,
            running: false,
            ended: false,
            events: Vec::new(),
            tools: Tools::default(),
            activity: Activity::default(),
            pending: Vec::new(),
            goal: None,
            queue: None,
            simulator: None,
            slash: None,
        }
    }

    /// The session ID used by all requests against this log.
    pub fn id(&self) -> &str {
        &self.id
    }

    /// The announced log ID, empty before the first control and on remote streams.
    pub fn log_id(&self) -> &str {
        &self.log_id
    }

    /// Count of MCP list invalidations in this log, including those sharing a sequence.
    pub fn mcp_revision(&self) -> u64 {
        self.mcp_revision
    }

    /// Count device settings invalidations even when they share a durable sequence.
    pub fn device_revision(&self) -> u64 {
        self.device_revision
    }

    /// Latest generated snapshot, including subsequent mode, usage and presence changes.
    pub fn info(&self) -> Option<&SessionInfo> {
        self.info.as_ref()
    }

    /// Whether replay has finished on the current subscription.
    pub fn caught_up(&self) -> bool {
        self.caught_up
    }

    /// Whether the current connection can accept mutations for this session.
    pub fn writable(&self) -> bool {
        self.caught_up
            && !self.ended
            && self
                .info
                .as_ref()
                .is_some_and(|info| !info.remote || info.remote_controllable)
    }

    /// Whether a turn is active, including one waiting for input.
    pub fn turn_running(&self) -> bool {
        self.running
    }

    /// Whether stopping this device's sidecar could interrupt a turn, task or subagent.
    pub fn has_active_work(&self) -> bool {
        !self.ended
            && !self.info.as_ref().is_some_and(|info| info.remote)
            && (self.running || self.activity.active())
    }

    /// Whether the host ended this session and the stream should stay closed.
    pub fn ended(&self) -> bool {
        self.ended
    }

    /// Ordered frames, including live deltas and excluding controls.
    pub fn events(&self) -> &[SessionEvent] {
        &self.events
    }

    /// Resolve an invocation by its tool_use_id, without copying message payloads.
    pub fn tool(&self, tool_use_id: &str) -> Option<ToolCall<'_>> {
        self.tools.get(tool_use_id, &self.events)
    }

    /// One entry per tool_use_id in order of first appearance.
    pub fn tools(&self) -> impl Iterator<Item = ToolCall<'_>> {
        self.tools.iter(&self.events)
    }

    /// Latest device activity and its original RFC 3339 event time, including an empty stop action.
    pub fn simulator_activity(&self) -> Option<(&SimulatorActivity, &str)> {
        let frame = &self.events[self.simulator?];
        let Event::SimulatorActivity(activity) = frame.event.as_ref()? else {
            return None;
        };
        Some((activity, &frame.timestamp))
    }

    /// Latest slash response and its original RFC 3339 event time.
    pub fn latest_slash(&self) -> Option<(&SlashCommandResult, &str)> {
        let frame = &self.events[self.slash?];
        let Event::SlashCommandResult(result) = frame.event.as_ref()? else {
            return None;
        };
        Some((result, &frame.timestamp))
    }

    /// The latest goal on this log. An explicit empty update clears the previous goal.
    pub fn goal(&self) -> Option<&Goal> {
        match self.events[self.goal?].event.as_ref()? {
            Event::GoalUpdated(update) => update.goal.as_ref(),
            _ => None,
        }
    }

    /// Latest queue snapshot, including held messages that survive a turn ending.
    pub fn queued(&self) -> &[UserMessage] {
        match self.queue.and_then(|i| self.events[i].event.as_ref()) {
            Some(Event::QueueChanged(queue)) => &queue.queued,
            _ => &[],
        }
    }

    /// Unresolved permission, question and plan events in arrival order.
    pub fn pending(&self) -> impl Iterator<Item = &SessionEvent> {
        self.pending.iter().map(|&index| &self.events[index])
    }

    /// Permission requests awaiting a decision independently of any tool renderer.
    pub fn pending_permissions(&self) -> impl Iterator<Item = &PermissionRequest> {
        self.pending().filter_map(|frame| match &frame.event {
            Some(Event::PermissionRequest(request)) => Some(request),
            _ => None,
        })
    }

    /// Request controls and resume after the last consumed durable event.
    pub fn subscribe(&mut self) -> SubscribeRequest {
        self.caught_up = false;
        SubscribeRequest {
            session_id: self.id.clone(),
            after_seq: self.cursor,
            control: true,
        }
    }

    /// Consume one frame in stream order. A changed log invalidates every previous index.
    pub fn apply(&mut self, frame: SubscribeResponse) -> Apply {
        if let Some(event) = frame.event {
            return self.record(event);
        }
        if frame
            .session
            .as_ref()
            .is_some_and(|info| info.id != self.id)
        {
            return Apply::Duplicate;
        }
        if frame.log_id != self.log_id && (!self.log_id.is_empty() || self.cursor > 0) {
            *self = Self::new(std::mem::take(&mut self.id));
            self.log_id = frame.log_id;
            return Apply::ReplayRequired;
        }
        self.log_id = frame.log_id;
        if let Some(info) = frame.session {
            self.replace_info(info);
            self.caught_up = true;
        }
        Apply::Control
    }

    fn record(&mut self, frame: SessionEvent) -> Apply {
        if frame.session_id != self.id
            || self.ended
            || matches!(&frame.event, Some(Event::SessionUpdated(info)) if info.id != self.id)
        {
            return Apply::Duplicate;
        }
        // Relay presence uses sequence zero. Live fragments share the previous durable seq.
        if frame.seq != 0 {
            let ephemeral = matches!(
                frame.event,
                Some(
                    Event::AssistantDelta(_)
                        | Event::McpToolProgress(_)
                        | Event::McpListChanged(_)
                        | Event::DeviceSettingsChanged(_)
                        | Event::EditorReview(_)
                )
            );
            // Worktree setup publishes both durable transitions and live progress.
            let progress = matches!(frame.event, Some(Event::WorktreeSetupUpdated(_)));
            if frame.seq < self.cursor || (frame.seq == self.cursor && !ephemeral && !progress) {
                return Apply::Duplicate;
            }
            if frame.seq > self.cursor.saturating_add(1) || (ephemeral && frame.seq > self.cursor) {
                self.caught_up = false;
                return Apply::ReplayRequired;
            }
            self.cursor = frame.seq;
        }
        if let Some(event) = &frame.event {
            self.activity.record(event);
            self.tools.record(event, self.events.len());
            self.record_metadata(event, frame.seq);
            match event {
                Event::AttemptChecked(_) => self.attempt_check = Some(self.events.len()),
                Event::McpListChanged(_) => self.mcp_revision += 1,
                Event::DeviceSettingsChanged(_) => self.device_revision += 1,
                Event::SimulatorActivity(_) => self.simulator = Some(self.events.len()),
                Event::SlashCommandResult(_) => self.slash = Some(self.events.len()),
                Event::GoalUpdated(_) => self.goal = Some(self.events.len()),
                Event::QueueChanged(_) => self.queue = Some(self.events.len()),
                Event::TurnStarted(_) => self.running = true,
                Event::TurnFinished(_) => self.finish_turn(),
                Event::SessionEnded(_) => {
                    self.ended = true;
                    self.running = false;
                    self.pending.clear();
                }
                Event::PermissionRequest(_) | Event::Question(_) | Event::PlanProposed(_) => {
                    self.pending.push(self.events.len());
                }
                Event::PermissionResolved(resolved) => self.pending.retain(|&i| {
                    !matches!(&self.events[i].event, Some(Event::PermissionRequest(p)) if p.request_id == resolved.request_id)
                }),
                Event::QuestionResolved(resolved) => self.pending.retain(|&i| {
                    !matches!(&self.events[i].event, Some(Event::Question(q)) if q.request_id == resolved.request_id)
                }),
                Event::PlanResolved(resolved) => self.pending.retain(|&i| {
                    !matches!(&self.events[i].event, Some(Event::PlanProposed(p)) if p.request_id == resolved.request_id)
                }),
                _ => {}
            }
        }
        self.events.push(frame);
        Apply::Applied
    }

    fn finish_turn(&mut self) {
        self.running = false;
        self.pending.retain(
            |&i| matches!(&self.events[i].event, Some(Event::Question(q)) if q.non_blocking),
        );
    }
}

#[cfg(test)]
mod tests;
