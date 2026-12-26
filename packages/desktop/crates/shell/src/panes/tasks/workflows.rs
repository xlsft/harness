use gpui::{Context, Div, SharedString, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_ui::{LoaderSize, Theme, column, icon, loading_mark, panel, row, tooltip};
use harness_wire::harness::agent::v1::{
    SessionEvent, TaskNode, TaskNodeStatus, WorkflowAgent, WorkflowInfo, WorkflowState,
};

use super::{Activity, Target, agents::state, index::workflow_running, view::output};

pub(super) fn groups(run: &WorkflowInfo) -> Vec<(&str, Vec<&WorkflowAgent>)> {
    let mut groups = vec![("", Vec::new())];
    groups.extend(run.phases.iter().map(|phase| (phase.as_str(), Vec::new())));
    for agent in &run.agents {
        let i = groups
            .iter()
            .position(|(phase, _)| *phase == agent.phase)
            .unwrap_or(0);
        groups[i].1.push(agent);
    }
    if groups[0].1.is_empty() {
        groups.remove(0);
    }
    groups
}

impl Activity {
    pub(super) fn workflow(
        &self,
        run: &WorkflowInfo,
        events: &[SessionEvent],
        writable: bool,
        cx: &Context<Self>,
    ) -> Div {
        let theme = Theme::current();

        let active = workflow_running(run);
        let (status, glyph) = match run.state() {
            WorkflowState::Running | WorkflowState::Unspecified => (
                run.current_phase.as_str(),
                loading_mark(
                    SharedString::from(format!("workflow-{}", run.id)),
                    LoaderSize::Inline,
                )
                .into_any_element(),
            ),
            WorkflowState::Finished => (
                tt("common.status.finished"),
                icon("check", 13., theme.ok).into_any_element(),
            ),
            WorkflowState::Failed => (
                tt("common.status.failed"),
                icon("x", 13., theme.bad).into_any_element(),
            ),
            WorkflowState::Interrupted => (
                tt("common.status.interrupted"),
                icon("x", 13., theme.muted).into_any_element(),
            ),
            WorkflowState::Stopped => (
                tt("common.status.stopped"),
                icon("x", 13., theme.muted).into_any_element(),
            ),
        };
        let count = format_tt("session.workflows.agentCount", &[&run.agents.len()]);
        let line = if status.is_empty() {
            count
        } else {
            format!("{status} · {count}")
        };
        let header = row()
            .h(px(38.))
            .gap(px(9.))
            .px(px(10.))
            .child(glyph)
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .truncate()
                    .text_color(theme.strong)
                    .child(run.name.clone()),
            )
            .child(
                div()
                    .text_size(px(11.5))
                    .text_color(theme.muted)
                    .child(line),
            )
            .when(active && writable, |header| {
                header.child(self.stop_button(Target::Workflow(run.id.clone()), cx))
            });
        let mut body = column()
            .border_t_1()
            .border_color(theme.line)
            .gap(px(4.))
            .p(px(10.))
            .text_color(theme.muted)
            .text_size(px(11.5))
            .child(run.description.clone())
            .when(!run.error.is_empty(), |body| {
                body.child(div().text_color(theme.bad).child(run.error.clone()))
            });
        for (phase, agents) in groups(run) {
            if !phase.is_empty() {
                body = body.child(
                    div()
                        .text_color(if active && run.current_phase == phase {
                            theme.strong
                        } else {
                            theme.text
                        })
                        .child(phase.to_owned()),
                );
            }
            for agent in agents {
                let status = if agent.cached {
                    tt("session.workflows.cached")
                } else {
                    state(
                        self.index
                            .agent(events, &agent.agent_id)
                            .map_or_else(|| agent.state(), |live| live.state()),
                    )
                };
                body = body.child(
                    row()
                        .gap(px(6.))
                        .pl(px(10.))
                        .child(
                            div()
                                .min_w_0()
                                .flex_1()
                                .truncate()
                                .child(agent.label.clone()),
                        )
                        .child(status),
                );
            }
        }
        if !run.log.is_empty() {
            body = body.child(output(
                run.log[run.log.len().saturating_sub(8)..].join("\n"),
                cx,
            ));
        }
        panel().flex_none().child(header).child(body)
    }
}

pub(super) fn graph(tasks: &[TaskNode]) -> Div {
    let theme = Theme::current();

    let done = tasks
        .iter()
        .filter(|task| task.status() == TaskNodeStatus::Done)
        .count();
    column()
        .flex_none()
        .gap(px(4.))
        .px(px(12.))
        .py(px(8.))
        .text_size(px(12.))
        .text_color(theme.muted)
        .child(format_tt(
            "session.workflows.graphProgress",
            &[&done, &tasks.len()],
        ))
        .children(tasks.iter().enumerate().map(|(index, task)| {
            let (status, color) = match task.status() {
                TaskNodeStatus::InProgress if !task.owner_name.is_empty() => (
                    format_tt("session.workflows.assignee", &[&task.owner_name]),
                    theme.accent,
                ),
                TaskNodeStatus::InProgress => (tt("common.status.inProgress").into(), theme.accent),
                TaskNodeStatus::Done => (tt("common.status.done").into(), theme.ok),
                TaskNodeStatus::Failed => (tt("common.status.failed").into(), theme.bad),
                TaskNodeStatus::Cancelled => (tt("common.status.cancelled").into(), theme.muted),
                _ if !task.waiting_for.is_empty() => (
                    format_tt(
                        "session.workflows.dependencies",
                        &[&task.waiting_for.join(", ")],
                    ),
                    theme.muted,
                ),
                _ => (tt("session.workflows.unassigned").into(), theme.muted),
            };
            let note = if task.note.is_empty() {
                &task.description
            } else {
                &task.note
            };
            row()
                .id(("task-graph", index))
                .gap(px(8.))
                .tooltip(tooltip(note.clone()))
                .child(task.id.clone())
                .child(
                    div()
                        .min_w_0()
                        .flex_1()
                        .truncate()
                        .text_color(theme.text)
                        .child(task.title.clone()),
                )
                .child(div().text_size(px(11.)).text_color(color).child(status))
        }))
}
