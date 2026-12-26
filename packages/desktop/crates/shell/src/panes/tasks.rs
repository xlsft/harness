//! Session-owned activity panels for background processes, workflows and subagents.

mod agents;
mod index;
mod share;
mod view;
mod workflows;

#[cfg(test)]
mod tests;

use gpui::{AnyView, App, Context, PromptButton, PromptLevel, Task, Timer, Window, prelude::*};
use harness_locales::tt;
use harness_session::{Session, subagent_running};
use harness_wire::harness::agent::v1::{
    GetSubagentTranscriptResponse, ListTasksRequest, ListTasksResponse, SessionEvent,
    StopSubagentRequest, StopTaskRequest, StopWorkflowRequest,
};
use std::collections::{HashMap, HashSet};
use std::time::Duration;

use super::{Pane, PaneContext, resource::Resource};
use index::{Index, workflow_running};

#[derive(Clone, Copy, Eq, PartialEq)]
enum Mode {
    Tasks,
    Agents,
}

#[derive(Clone, Debug, Eq, Hash, PartialEq)]
enum Target {
    Task(String),
    Agent(String),
    Workflow(String),
}

struct Activity {
    context: PaneContext,
    mode: Mode,
    index: Index,
    snapshot: Resource<ListTasksResponse>,
    share: share::Share,
    stop: Resource<()>,
    pending: Option<Target>,
    stopped: HashSet<Target>,
    cleared: HashSet<Target>,
    expanded: HashMap<Target, bool>,
    collapsed: bool,
    selected: Option<(String, i32, i32)>,
    history: Resource<GetSubagentTranscriptResponse>,
    outputs: HashSet<usize>,
    clock: Option<Task<()>>,
}

pub(super) fn open(ctx: PaneContext, _: &mut Window, cx: &mut App) -> AnyView {
    Activity::open(ctx, Mode::Tasks, cx)
}

pub(super) fn open_agents(ctx: PaneContext, _: &mut Window, cx: &mut App) -> AnyView {
    Activity::open(ctx, Mode::Agents, cx)
}

impl Activity {
    fn open(context: PaneContext, mode: Mode, cx: &mut App) -> AnyView {
        cx.new(|cx| {
            let mut view = Self {
                context,
                mode,
                index: Index::default(),
                snapshot: Resource::default(),
                share: share::Share::default(),
                stop: Resource::default(),
                pending: None,
                stopped: HashSet::new(),
                cleared: HashSet::new(),
                expanded: HashMap::new(),
                collapsed: false,
                selected: None,
                history: Resource::default(),
                outputs: HashSet::new(),
                clock: None,
            };
            if let Some(session) = view
                .context
                .session
                .as_ref()
                .and_then(|session| session.read().ok())
            {
                view.index.update(session.log_id(), session.events());
            }
            view.load(cx);
            view
        })
        .into()
    }

    fn load(&mut self, cx: &mut Context<Self>) {
        if self.mode != Mode::Tasks || self.context.session_id.is_empty() {
            return;
        }
        let service = self.context.service.clone();
        let request = ListTasksRequest {
            session_id: self.context.session_id.clone(),
        };
        self.snapshot
            .refresh(cx, |view| &mut view.snapshot, async move {
                service.list_tasks(request).await
            });
    }

    fn sync(&mut self, session: &Session, cx: &mut Context<Self>) {
        if self.index.update(session.log_id(), session.events()) {
            self.snapshot.clear();
            self.share = share::Share::default();
            self.history.clear();
            self.stop.clear();
            self.pending = None;
            self.selected = None;
            self.cleared.clear();
            self.expanded.clear();
            self.stopped.clear();
            self.outputs.clear();
            self.load(cx);
        }
        self.stopped.retain(|target| {
            self.index
                .running(target, session.events(), self.snapshot.data())
        });
        self.sync_transcript(session.events(), cx);
    }

    fn clock(&mut self, active: bool, cx: &mut Context<Self>) {
        if !active {
            self.clock = None;
        } else if self.clock.is_none() {
            self.clock = Some(cx.spawn(async move |view, cx| {
                Timer::after(Duration::from_secs(1)).await;
                let _ = view.update(cx, |view, cx| {
                    view.clock = None;
                    cx.notify();
                });
            }));
        }
    }

    fn clear_finished(&mut self, cx: &mut Context<Self>) {
        let Some(handle) = self.context.session.clone() else {
            return;
        };
        let Ok(session) = handle.read() else { return };
        self.sync(&session, cx);
        let events = session.events();
        let mut cleared = Vec::new();
        match self.mode {
            Mode::Agents => {
                for agent in self
                    .index
                    .agents(events)
                    .filter(|agent| !subagent_running(agent.state()))
                {
                    cleared.push(Target::Agent(agent.id.clone()));
                }
            }
            Mode::Tasks => {
                for (id, _) in self
                    .index
                    .runs(events, self.snapshot.data())
                    .filter(|(_, task)| !task.running())
                {
                    cleared.push(Target::Task(id.to_owned()));
                }
                for run in self
                    .index
                    .workflows(events)
                    .filter(|run| !workflow_running(run))
                {
                    cleared.push(Target::Workflow(run.id.clone()));
                }
            }
        }
        for target in cleared {
            self.expanded.remove(&target);
            self.cleared.insert(target);
        }
        self.sync_transcript(events, cx);
        cx.notify();
    }

    fn writable(&self, session: &Session) -> bool {
        session.id() == self.context.session_id
            && session.writable()
            && session.info().is_some_and(|info| !info.archived)
    }

    fn can_stop(&self, session: &Session, target: &Target) -> bool {
        self.writable(session)
            && session.log_id() == self.index.log
            && !self.stopped.contains(target)
            && self
                .index
                .running(target, session.events(), self.snapshot.data())
    }

    fn confirm_stop(&mut self, target: Target, window: &mut Window, cx: &mut Context<Self>) {
        if self.pending.is_some() || self.stop.loading() {
            return;
        }
        let Some(handle) = self.context.session.clone() else {
            return;
        };
        let Ok(session) = handle.read() else { return };
        self.sync(&session, cx);
        if !self.can_stop(&session, &target) {
            return;
        }
        self.pending = Some(target.clone());
        let prompt = window.prompt(
            PromptLevel::Warning,
            tt("tasks.stop.confirm"),
            Some(match &target {
                Target::Task(id) | Target::Agent(id) | Target::Workflow(id) => id,
            }),
            &[
                PromptButton::cancel(tt("common.action.cancel")),
                PromptButton::new(tt("common.action.stop")),
            ],
            cx,
        );
        let log = self.index.log.clone();
        cx.spawn(async move |owner, cx| {
            let answer = prompt.await;
            let _ = owner.update(cx, |this, cx| {
                if this.index.log != log || this.pending.as_ref() != Some(&target) {
                    return;
                }
                this.pending = None;
                if matches!(answer, Ok(1)) {
                    this.stop(target, cx);
                }
                cx.notify();
            });
        })
        .detach();
        cx.notify();
    }

    fn stop(&mut self, target: Target, cx: &mut Context<Self>) {
        let Some(handle) = self.context.session.clone() else {
            return;
        };
        let Ok(session) = handle.read() else { return };
        if self.stop.loading() || self.index.log != session.log_id() {
            return;
        }
        self.sync(&session, cx);
        if !self.can_stop(&session, &target) {
            return;
        }
        let service = self.context.service.clone();
        let session_id = self.context.session_id.clone();
        let operation = target.clone();
        self.stop.load_then(
            cx,
            |view| &mut view.stop,
            async move {
                match operation {
                    Target::Task(task_id) => {
                        service
                            .stop_task(StopTaskRequest {
                                session_id,
                                task_id,
                            })
                            .await?;
                    }
                    Target::Agent(agent_id) => {
                        service
                            .stop_subagent(StopSubagentRequest {
                                session_id,
                                agent_id,
                            })
                            .await?;
                    }
                    Target::Workflow(workflow_id) => {
                        service
                            .stop_workflow(StopWorkflowRequest {
                                session_id,
                                workflow_id,
                            })
                            .await?;
                    }
                }
                Ok(())
            },
            move |this, cx| {
                this.stopped.insert(target);
                this.load(cx);
            },
        );
    }
}

impl Index {
    fn running(
        &self,
        target: &Target,
        events: &[SessionEvent],
        snapshot: Option<&ListTasksResponse>,
    ) -> bool {
        match target {
            Target::Task(id) => self
                .runs(events, snapshot)
                .any(|(key, task)| key == id && task.running()),
            Target::Agent(id) => self
                .agent(events, id)
                .is_some_and(|agent| subagent_running(agent.state())),
            Target::Workflow(id) => self
                .workflows(events)
                .any(|run| &run.id == id && workflow_running(run)),
        }
    }
}
