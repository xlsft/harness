//! Session plan and task tracking presentations.

use gpui::{Div, div, prelude::*, px};
use harness_intents::ShowActivity;
use harness_locales::{format_tt, tt};
use harness_session::Session;
use harness_ui::{LoaderSize, Theme, column, icon, list_action, loading_mark, panel, row};
use harness_wire::harness::agent::v1::{session_event::Event, todo::Status};
use harness_workspace::{Action, Placement, ToolPresentation, tool_summary};

const TASK_ACTIONS: &[Action] = &[Action::interrupt()];

const fn task(id: &'static str, name: &'static str) -> ToolPresentation {
    ToolPresentation {
        title: |call| tool_summary(call, &[]),
        actions: TASK_ACTIONS,
        ..ToolPresentation::exact(id, name)
    }
}

/// The authoritative plan event replaces TodoWrite. Task tools keep their sidecar summaries and output.
pub const TOOLS: &[ToolPresentation] = &[
    ToolPresentation::hidden("todo.write", "TodoWrite"),
    task("todo.input", "TaskInput"),
    task("todo.stop", "TaskStop"),
    task("todo.add", "TaskGraphAdd"),
    task("todo.claim", "TaskGraphClaim"),
    task("todo.update", "TaskGraphUpdate"),
    task("todo.list", "TaskGraphList"),
];

/// Keep unfinished work below the latest messages and leave a finished plan at its last update.
pub fn placement(event: &Event) -> Option<Placement> {
    let Event::TodosUpdated(update) = event else {
        return None;
    };
    if update.todos.is_empty() {
        return Some(Placement::Remove);
    }
    if update
        .todos
        .iter()
        .any(|todo| todo.status() != Status::Completed)
    {
        return Some(Placement::Pinned);
    }
    Some(Placement::Inline)
}

fn running_label(count: usize) -> Option<String> {
    match count {
        0 => None,
        1 => Some(tt("tools.todo.runningCountOne").into()),
        _ => Some(format_tt("tools.todo.runningCountMany", &[&count])),
    }
}

/// Render the original checklist with live work counts from the owning session.
pub fn render(event: &Event, session: &Session) -> Div {
    let theme = Theme::current();

    let Event::TodosUpdated(update) = event else {
        return div();
    };
    panel()
        .relative()
        .border_l_0()
        .pl(px(16.))
        .pr(px(13.))
        .py(px(10.))
        .gap(px(6.))
        .child(
            div()
                .absolute()
                .left_0()
                .top_0()
                .bottom_0()
                .w(px(3.))
                .bg(theme.accent),
        )
        .child(
            div()
                .text_size(px(12.))
                .text_color(theme.muted)
                .child(tt("common.label.plan")),
        )
        .children(update.todos.iter().enumerate().map(|(index, todo)| {
            let status = todo.status();
            let (agents, tasks) = session.todo_work(todo);
            let (marker, color) = match status {
                Status::Completed => (
                    icon("checkbox-checked", 15., theme.ok).into_any_element(),
                    theme.muted,
                ),
                Status::InProgress => (
                    loading_mark(("todo", index), LoaderSize::Inline).into_any_element(),
                    theme.strong,
                ),
                Status::Pending | Status::Unspecified => (
                    icon("checkbox", 15., theme.muted).into_any_element(),
                    theme.text,
                ),
            };
            column()
                .gap(px(2.))
                .child(
                    row()
                        .gap(px(9.))
                        .text_size(px(12.5))
                        .text_color(color)
                        .child(marker)
                        .child(
                            div()
                                .flex_1()
                                .min_w_0()
                                .when(status == Status::Completed, |label| label.line_through())
                                .child(todo.content.clone()),
                        ),
                )
                .when_some(running_label(agents + tasks), |item, text| {
                    let action = ShowActivity {
                        session_id: session.id().to_owned(),
                        agents: agents > 0,
                        tasks: tasks > 0,
                    };
                    item.child(
                        list_action(div().id(("todo-work", index)))
                            .on_click(move |_, window, cx| {
                                window.dispatch_action(Box::new(action.clone()), cx)
                            })
                            .ml(px(24.))
                            .text_size(px(11.5))
                            .text_color(theme.muted)
                            .child(text),
                    )
                })
        }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_show_live_work() {
        assert_eq!(running_label(0), None);
        assert_eq!(running_label(1).as_deref(), Some("1 running task"));
        assert_eq!(running_label(3).as_deref(), Some("3 running tasks"));
    }
}
