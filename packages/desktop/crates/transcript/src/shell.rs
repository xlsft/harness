//! Session shell commands keep one chronological row as output arrives.
use crate::{Transcript, task::output_body, timeline::Row};
use gpui::{Context, Div, EventEmitter, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_session::Session;
use harness_ui::{Theme, icon, icon_button, mono, panel, row};
use harness_wire::harness::agent::v1::{
    StopShellCommandRequest, session_event::Event, user_shell_finished::Reason,
};

impl EventEmitter<StopShellCommandRequest> for Transcript {}

const LIVE_OUTPUT_BYTES: usize = 64 * 1024;

#[derive(Default)]
pub(super) struct Run {
    pub start: Option<usize>,
    pub finish: Option<usize>,
    output: String,
}

impl Run {
    pub(super) fn clear(&mut self) {
        self.output = String::new();
    }
    pub(super) fn append(&mut self, text: &str) {
        if self.finish.is_some() {
            return;
        }
        self.output.push_str(text);
        let offset = self.output.len().saturating_sub(LIVE_OUTPUT_BYTES);
        if offset > 0 {
            let cut = self.output.ceil_char_boundary(offset);
            self.output.drain(..cut);
        }
    }

    pub(super) fn render(
        &self,
        index: usize,
        session: &Session,
        theme: Theme,
        cx: &Context<Transcript>,
    ) -> Div {
        let event = |i: usize| session.events().get(i)?.event.as_ref();
        let started = self.start.and_then(event).and_then(|event| match event {
            Event::UserShellStarted(item) => Some(item),
            _ => None,
        });
        let finished = self.finish.and_then(event).and_then(|event| match event {
            Event::UserShellFinished(item) => Some(item),
            _ => None,
        });
        let command = finished
            .map(|item| item.command.as_str())
            .filter(|value| !value.is_empty())
            .or_else(|| started.map(|item| item.command.as_str()))
            .unwrap_or_default();
        let (status, color) = match finished {
            None => (tt("common.status.running").to_owned(), theme.muted),
            Some(item) => match item.reason() {
                Reason::Stopped | Reason::SessionClosed => {
                    (tt("common.status.stopped").to_owned(), theme.muted)
                }
                Reason::TimeLimit => (tt("process.status.timedOut").to_owned(), theme.warn),
                Reason::Failed => (tt("common.status.failed").to_owned(), theme.bad),
                _ => (
                    format_tt("process.status.exitCode", &[&item.exit_code]),
                    if item.exit_code == 0 {
                        theme.ok
                    } else {
                        theme.bad
                    },
                ),
            },
        };
        let mut heading = row()
            .px(px(12.))
            .py(px(8.))
            .gap_2()
            .text_size(px(12.))
            .child(icon("term", 14., theme.muted))
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .truncate()
                    .font_family(mono(cx))
                    .child(command.to_owned()),
            )
            .child(div().text_color(color).child(status));
        if finished.is_none()
            && session.writable()
            && let Some(started) = started
        {
            let request = StopShellCommandRequest {
                session_id: session.id().to_owned(),
                command_id: started.command_id.clone(),
            };
            let log = session.log_id().to_owned();
            heading=heading.child(icon_button(("stop-user-shell",index),"stop",tt("common.action.stop"),theme)
                .on_click(cx.listener(move |view,_,_,cx| {
                    if view.log_id==log && view.timeline.shells.get(&request.command_id)==Some(&index)
                       && matches!(view.timeline.rows.get(index),Some(Row::Shell(run)) if run.finish.is_none()) {
                        cx.emit(request.clone());
                    }
                })));
        }
        let mut card = panel(theme).w_full().min_w_0().child(heading);
        let stdout = finished.map_or(self.output.as_str(), |f| f.stdout.as_str());
        if !stdout.is_empty() {
            card = card.child(output_body(("shell-stdout", index), stdout, theme, cx));
        }
        if let Some(item) = finished {
            if !item.stderr.is_empty() {
                card = card.child(output_body(
                    ("shell-stderr", index),
                    &item.stderr,
                    theme,
                    cx,
                ));
            }
            if !item.error.is_empty() {
                card = card.child(crate::content::warning(item.error.clone(), theme));
            }
            if item.truncated {
                card = card.child(crate::content::warning(
                    tt("transcript.shell.truncated").to_owned(),
                    theme,
                ));
            }
        }
        card
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::timeline::Timeline;
    use harness_wire::harness::agent::v1::{
        SessionEvent, UserShellFinished, UserShellOutput, UserShellStarted,
    };

    #[test]
    fn output_stays_on_the_original_row_and_late_subscribers_get_finished_rows() {
        let mut timeline = Timeline::default();
        let frame = |event| SessionEvent {
            event: Some(event),
            ..Default::default()
        };
        let mut events = vec![
            frame(Event::UserShellStarted(UserShellStarted {
                command_id: "one".into(),
                ..Default::default()
            })),
            frame(Event::UserShellOutput(UserShellOutput {
                command_id: "one".into(),
                text: "progress".into(),
            })),
        ];
        timeline.append(&events, &Default::default(), &[]);
        assert!(matches!(&timeline.rows[..],[Row::Shell(run)] if run.output=="progress"));
        for id in ["two", "one"] {
            events.push(frame(Event::UserShellFinished(UserShellFinished {
                command_id: id.into(),
                ..Default::default()
            })));
        }
        events.push(events[1].clone());
        timeline.append(&events, &Default::default(), &[]);
        assert!(
            matches!(&timeline.rows[..],[Row::Shell(first),Row::Shell(second)] if first.finish==Some(3) && first.output.is_empty() && second.start.is_none() && second.finish==Some(2))
        );
    }
}
