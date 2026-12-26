use gpui::{Context, Div, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_session::subagent_running;
use harness_ui::{Theme, column, icon, list_action, pane, row, tooltip};
use harness_wire::harness::agent::v1::{
    GetSubagentTranscriptRequest, SessionEvent, SubagentInfo, SubagentState, SubagentStepStatus,
    subagent_transcript_item::Kind,
};

use super::{Activity, Target, view::output};

pub(super) fn state(state: SubagentState) -> &'static str {
    match state {
        SubagentState::Unspecified | SubagentState::Queued => tt("common.status.queued"),
        SubagentState::Running => tt("common.status.running"),
        SubagentState::Finished => tt("common.status.finished"),
        SubagentState::Failed => tt("common.status.failed"),
        SubagentState::Stopped => tt("common.status.stopped"),
        SubagentState::Interrupted => tt("common.status.interrupted"),
    }
}

impl Activity {
    pub(super) fn sync_transcript(&mut self, events: &[SessionEvent], cx: &mut Context<Self>) {
        let selected = self.expanded.iter().find_map(|(target, open)| {
            let Target::Agent(id) = target else {
                return None;
            };
            if !open {
                return None;
            }
            let agent = self.index.agent(events, id)?;
            Some((id.clone(), agent.tool_calls, agent.state))
        });
        if self.selected == selected {
            return;
        }
        if self.selected.as_ref().map(|item| &item.0) != selected.as_ref().map(|item| &item.0) {
            self.history.clear();
            self.outputs.clear();
        }
        self.selected = selected;
        self.refresh_transcript(cx);
    }

    fn refresh_transcript(&mut self, cx: &mut Context<Self>) {
        let Some((id, _, _)) = &self.selected else {
            return;
        };
        let service = self.context.service.clone();
        let request = GetSubagentTranscriptRequest {
            session_id: self.context.session_id.clone(),
            agent_id: id.clone(),
        };
        self.history
            .refresh(cx, |view| &mut view.history, async move {
                service.get_subagent_transcript(request).await
            });
    }

    pub(super) fn agent_details(
        &self,
        agent: &SubagentInfo,
        open: bool,
        theme: Theme,
        cx: &Context<Self>,
    ) -> Option<Div> {
        let steps = subagent_running(agent.state()) && !agent.steps.is_empty();
        if !steps && !open {
            return None;
        }
        let mut details = column().text_size(px(12.)).text_color(theme.muted);
        if steps {
            details = details.child(
                column()
                    .border_t_1()
                    .border_color(theme.line)
                    .py(px(6.))
                    .pr(px(10.))
                    .pl(px(29.))
                    .child(format_tt("agents.usage.toolCalls", &[&agent.tool_calls]))
                    .children(agent.steps.iter().map(|step| {
                        let (glyph, color) = match step.status() {
                            SubagentStepStatus::Done => ("check", theme.ok),
                            SubagentStepStatus::Running => ("loading", theme.accent),
                            SubagentStepStatus::Failed => ("x", theme.bad),
                            SubagentStepStatus::Unspecified => ("dot", theme.line_strong),
                        };
                        row()
                            .h(px(26.))
                            .gap(px(8.))
                            .border_l_1()
                            .border_color(theme.line)
                            .pl(px(10.))
                            .child(icon(glyph, 12., color))
                            .child(
                                div()
                                    .min_w_0()
                                    .flex_1()
                                    .truncate()
                                    .child(format!("{} {}", step.tool, step.target)),
                            )
                    })),
            );
        }
        if !open {
            return Some(details);
        }
        let mut history = column()
            .id("agent-history")
            .max_h(px(420.))
            .overflow_y_scroll()
            .gap(px(8.))
            .border_t_1()
            .border_color(theme.line)
            .px(px(10.))
            .py(px(8.));
        if let Some(error) = self.history.error() {
            history = history.child(pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.refresh_transcript(cx)),
            ));
        } else if let Some(response) = self.history.data() {
            if response.items.is_empty() {
                history = history.child(tt("session.agents.emptyOutput"));
            }
            for (i, item) in response.items.iter().enumerate() {
                if item.kind() == Kind::Tool {
                    let expanded = self.outputs.contains(&i);
                    let target = format!("{} {}", item.tool_name, item.target);
                    history = history.child(
                        list_action(row().id(("agent-output", i)), theme)
                            .tooltip(tooltip(target.clone()))
                            .gap(px(6.))
                            .child(icon(
                                if expanded { "down" } else { "right" },
                                12.,
                                theme.muted,
                            ))
                            .child(
                                div()
                                    .min_w_0()
                                    .truncate()
                                    .text_color(if item.is_error {
                                        theme.bad
                                    } else {
                                        theme.muted
                                    })
                                    .child(target),
                            )
                            .on_click(cx.listener(move |this, _, _, cx| {
                                if !this.outputs.remove(&i) {
                                    this.outputs.insert(i);
                                }
                                cx.notify();
                            })),
                    );
                    if expanded {
                        history = history.child(
                            column()
                                .id(("agent-tool", i))
                                .max_h(px(200.))
                                .overflow_y_scroll()
                                .child(output(item.output.clone(), theme, cx)),
                        );
                    }
                    continue;
                }
                let user = item.kind() == Kind::User;
                history = history.child(
                    div()
                        .border_l_2()
                        .pl(px(8.))
                        .border_color(if user { theme.line } else { theme.accent })
                        .text_color(if user { theme.muted } else { theme.text })
                        .child(harness_markdown::blocks(
                            ("agent-text", i),
                            &item.text,
                            &theme,
                        )),
                );
            }
        } else {
            history = history.child(pane::loading(theme));
        }
        Some(details.child(history))
    }
}
