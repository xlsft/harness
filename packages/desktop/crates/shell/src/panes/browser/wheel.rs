//! Backpressure on the viewer input channel. Only a saturated wheel starts a backlog.
use super::{Browser, Frame};
use gpui::{Context, Task};
use harness_locales::tt;
use serde_json::Value;
use std::{collections::VecDeque, time::Duration};

// Bound distinct targets and gesture boundaries even when a writer stalls permanently.
const MAX_PENDING: usize = 64;
const RETRY: Duration = Duration::from_millis(8);

#[derive(Default)]
pub(super) struct Backlog {
    pending: VecDeque<(Value, usize)>,
    // One confirmed group, bounded by the live strip. Never enqueue a frame per tab.
    pub(super) closing: VecDeque<String>,
    retry: Option<Task<()>>,
    transient: Option<&'static str>,
}

fn wheel(command: &Value) -> bool {
    command["type"] == "mouse" && command["event"] == "wheel"
}

// Match dispatchCommands in the Go viewer. Never cross an intervening command.
fn merge(last: &mut Value, next: &Value) -> bool {
    if !wheel(last)
        || !wheel(next)
        || ["tab", "x", "y", "modifiers"]
            .iter()
            .any(|key| last[*key] != next[*key])
    {
        return false;
    }
    let sum = |axis: &str| Some(last[axis].as_f64()? + next[axis].as_f64()?);
    let (Some(x), Some(y)) = (sum("deltaX"), sum("deltaY")) else {
        return false;
    };
    if !x.is_finite() || !y.is_finite() {
        return false;
    }
    last["deltaX"] = x.into();
    last["deltaY"] = y.into();
    true
}

impl Backlog {
    pub(super) fn is_empty(&self) -> bool {
        self.pending.is_empty()
    }

    pub(super) fn cancel(&mut self) {
        self.retry = None;
        self.pending.clear();
        self.closing.clear();
    }

    pub(super) fn remove_inspector(&mut self, id: &str) {
        self.pending.retain(|(cmd, _)| cmd["tab"] != id);
    }

    pub(super) fn hide(&mut self) -> bool {
        // A queued down may be the first press or a repeat of a key already
        // held by Chrome. Only socket cleanup can release it without replay.
        if self.pending.iter().any(|(cmd, _)| cmd["event"] == "down") {
            self.cancel();
            return false;
        }
        self.pending
            .retain(|(cmd, _)| !wheel(cmd) && cmd["event"] != "move");
        // A pending tab selection shares this retry even after the last wheel is dropped.
        true
    }

    fn enqueue(&mut self, command: &Value, reserved: usize) -> bool {
        if let Some((last, _)) = self.pending.back_mut() {
            if merge(last, command) {
                return true;
            }
            if !matches!(command["type"].as_str(), Some("mouse" | "key")) {
                return false;
            }
        } else if !wheel(command) {
            return false;
        }
        if self.pending.len() + reserved >= MAX_PENDING {
            return false;
        }
        self.pending.push_back((command.clone(), reserved));
        true
    }

    // A local mouse/key up retires capture immediately, but the viewer may still
    // have its down until the ordered backlog reaches the socket.
    pub(super) fn pending_release(&self, target: Option<&str>) -> bool {
        self.pending.iter().any(|(command, _)| {
            matches!(command["type"].as_str(), Some("mouse" | "key"))
                && command["event"] == "up"
                && target.is_none_or(|id| command["tab"] == id)
        })
    }
}

impl Browser {
    pub(super) fn report_input_failure(&mut self, cx: &mut Context<Self>) {
        self.backlog.transient = None;
        let message = tt("browser.connection.updateFailed");
        if self.notice.replace(message) != Some(message) {
            cx.notify();
        }
    }

    fn channel_failure(&mut self, cx: &mut Context<Self>) {
        if self.notice != Some(tt("browser.connection.updateFailed")) {
            self.report_input_failure(cx);
            self.backlog.transient = self.notice;
        }
    }

    pub(super) fn recovered_input(&mut self, cx: &mut Context<Self>) {
        if let Some(message) = self.backlog.transient.take()
            && self.notice == Some(message)
        {
            self.notice = None;
            cx.notify();
        }
    }

    pub(super) fn deliver(
        &mut self,
        command: &Value,
        reserved: usize,
        cx: &mut Context<Self>,
    ) -> bool {
        // A writer can recover between trackpad events, before the retry fires.
        // Keep the queue intact unless the new press and its release also fit.
        if !self.backlog.is_empty()
            && self.switching.is_none()
            && self.backlog.closing.is_empty()
            && self.input.as_ref().is_some_and(|input| {
                input.len() + self.backlog.pending.len() + reserved
                    < input.capacity().unwrap_or(usize::MAX)
            })
        {
            self.backlog.retry = None;
            self.drain_input(cx);
        }
        let Some(input) = &self.input else {
            return false;
        };
        let limit = input.capacity().unwrap_or(usize::MAX);
        if !input.is_closed() && reserved < limit {
            if self.backlog.pending.is_empty() && input.len() + reserved < limit {
                if input.try_send(Frame::Text(command.to_string())).is_ok() {
                    self.recovered_input(cx);
                    return true;
                }
            } else if self.backlog.enqueue(command, reserved) {
                self.schedule_input(cx);
                return true;
            }
        }
        if command["event"] != "move" {
            self.channel_failure(cx);
        }
        false
    }

    // A final wheel event has no subsequent input to wake it. Keep just one retry
    // while blocked, and release it with the surface instead of retaining a sender.
    pub(super) fn schedule_input(&mut self, cx: &mut Context<Self>) {
        if self.backlog.retry.is_some() {
            return;
        }
        let timer = cx.background_executor().timer(RETRY);
        self.backlog.retry = Some(cx.spawn(async move |pane, cx| {
            timer.await;
            let _ = pane.update(cx, |pane, cx| {
                pane.backlog.retry = None;
                pane.drain_input(cx);
            });
        }));
    }

    fn drain_input(&mut self, cx: &mut Context<Self>) {
        if !self.local() || self.state.is_none() {
            self.backlog.cancel();
            return;
        }
        let Some(input) = &self.input else {
            self.backlog.cancel();
            return;
        };
        while let Some((command, reserved)) = self.backlog.pending.front() {
            if input.is_closed() {
                self.backlog.cancel();
                self.switching = None;
                self.channel_failure(cx);
                return;
            }
            if input
                .capacity()
                .is_some_and(|limit| input.len() + *reserved >= limit)
            {
                self.schedule_input(cx);
                return;
            }
            if input.try_send(Frame::Text(command.to_string())).is_err() {
                self.backlog.cancel();
                self.switching = None;
                self.channel_failure(cx);
                return;
            }
            self.backlog.pending.pop_front();
        }
        self.recovered_input(cx);
        self.flush_switch(cx);
        self.flush_group(cx);
    }
}
