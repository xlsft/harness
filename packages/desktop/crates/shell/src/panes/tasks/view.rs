use chrono::{DateTime, Utc};
use gpui::{AnyElement, Context, Div, Render, SharedString, Window, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_session::{Session, subagent_running};
use harness_ui::{
    Theme, button, column, icon, icon_button, list_action, mono, pane, panel, row, spinner, tooltip,
};
use harness_wire::harness::agent::v1::{SubagentInfo, SubagentState, task_finished::Reason};
use harness_workspace::duration;

use super::{
    Activity, Mode, Pane, Target,
    index::{Run, workflow_running},
};

enum Item<'a> {
    Process(&'a str, Run<'a>),
    Agent(&'a SubagentInfo),
}

impl Item<'_> {
    fn target(&self) -> Target {
        match self {
            Self::Process(id, _) => Target::Task((*id).to_owned()),
            Self::Agent(agent) => Target::Agent(agent.id.clone()),
        }
    }

    fn running(&self) -> bool {
        match self {
            Self::Process(_, task) => task.running(),
            Self::Agent(agent) => subagent_running(agent.state()),
        }
    }
}

impl Render for Activity {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::from_appearance(window.appearance());
        let Some(handle) = self.context.session.clone() else {
            return pane::empty("session", tt("session.tasks.openSession"), "", theme);
        };
        let Ok(session) = handle.read() else {
            return pane::error(tt("session.error.unavailable"), theme);
        };
        self.sync(&session, cx);
        let events = session.events();
        let items: Vec<_> = match self.mode {
            Mode::Tasks => self
                .index
                .runs(events, self.snapshot.data())
                .map(|(id, task)| Item::Process(id, task))
                .collect(),
            Mode::Agents => self.index.agents(events).map(Item::Agent).collect(),
        };
        let (active, finished): (Vec<_>, Vec<_>) = items
            .into_iter()
            .filter(|item| item.running() || !self.cleared.contains(&item.target()))
            .partition(Item::running);
        let mut frame = pane::frame(theme);
        let writable = self.writable(&session);
        let workflows: Vec<_> = self
            .index
            .workflows(events)
            .filter(|run| {
                self.mode == Mode::Tasks
                    && (workflow_running(run)
                        || !self.cleared.contains(&Target::Workflow(run.id.clone())))
            })
            .collect();
        let graph = self.index.graph(events);
        let removable = !finished.is_empty() || workflows.iter().any(|run| !workflow_running(run));
        frame = frame.child(
            pane::toolbar(theme)
                .justify_end()
                .when(self.mode == Mode::Tasks, |bar| {
                    bar.child(
                        icon_button("refresh", "refresh", tt("common.action.refresh"), theme)
                            .disabled(self.snapshot.loading())
                            .on_click(cx.listener(|this, _, _, cx| this.load(cx))),
                    )
                })
                .child(
                    icon_button("clear", "trash", tt("session.tasks.clearFinished"), theme)
                        .disabled(!removable)
                        .on_click(cx.listener(|this, _, _, cx| this.clear_finished(cx))),
                ),
        );
        if let Some(error) = self.stop.error() {
            frame = frame.child(div().p_2().text_color(theme.bad).child(error.to_owned()));
        }
        let empty = active.is_empty()
            && finished.is_empty()
            && workflows.is_empty()
            && (self.mode == Mode::Agents || graph.is_empty());
        if let Some(error) = self.snapshot.error() {
            frame = frame.child(pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.load(cx)),
            ));
            if empty {
                return frame;
            }
        }
        if empty {
            self.clock = None;
            return frame.child(if self.snapshot.loading() || !session.caught_up() {
                pane::loading(theme)
            } else {
                match self.mode {
                    Mode::Agents => pane::empty(
                        "ai",
                        tt("session.agents.empty"),
                        tt("session.agents.emptyHint"),
                        theme,
                    ),
                    Mode::Tasks => pane::empty(
                        "term",
                        tt("session.tasks.empty"),
                        tt("session.tasks.emptyHint"),
                        theme,
                    ),
                }
            });
        }
        let mut body = pane::body("activity-scroll", theme);
        if !workflows.is_empty() {
            body = body
                .child(count(tt("session.workflows.title"), workflows.len(), theme))
                .children(
                    workflows
                        .into_iter()
                        .map(|run| self.workflow(run, events, writable, theme, cx)),
                );
        }
        body = body.child(count(tt("common.status.running"), active.len(), theme));
        let first = active.first().map(Item::target);
        let timed = !active.is_empty();
        let add = |item: Item<'_>| {
            let auto = self.mode == Mode::Tasks && first.as_ref() == Some(&item.target());
            self.card(item, auto, &session, theme, cx)
        };
        body = body.children(active.into_iter().map(add));
        if self.mode == Mode::Tasks && !graph.is_empty() {
            body = body.child(super::workflows::graph(graph, theme));
        }
        if !finished.is_empty() {
            body = body.child(
                list_action(row().id("finished"), theme)
                    .pt(px(12.))
                    .gap(px(6.))
                    .child(icon(
                        if self.collapsed { "right" } else { "down" },
                        11.,
                        theme.muted,
                    ))
                    .child(count(tt("common.status.finished"), finished.len(), theme))
                    .on_click(cx.listener(|this, _, _, cx| {
                        this.collapsed = !this.collapsed;
                        cx.notify();
                    })),
            );
            if !self.collapsed {
                body = body.children(finished.into_iter().map(add));
            }
        }
        self.clock(timed, cx);
        frame.child(body)
    }
}

fn count(label: &'static str, n: usize, theme: Theme) -> Div {
    pane::section(label, theme).child(div().text_color(theme.strong).child(n.to_string()))
}

impl Activity {
    fn card(
        &self,
        item: Item<'_>,
        auto: bool,
        session: &Session,
        theme: Theme,
        cx: &Context<Self>,
    ) -> Div {
        let target = item.target();
        let active = item.running();
        let open = self.expanded.get(&target).copied().unwrap_or(auto);
        let key = SharedString::from(format!("activity-{target:?}"));
        let toggle = target.clone();
        let mut header = list_action(row().id(key.clone()), theme)
            .h_full()
            .flex_1()
            .min_w_0()
            .gap(px(8.))
            .child(icon(if open { "down" } else { "right" }, 12., theme.muted))
            .on_click(cx.listener(move |this, _, _, cx| {
                if this.mode == Mode::Agents {
                    this.expanded.clear();
                }
                this.expanded.insert(toggle.clone(), !open);
                cx.notify();
            }));
        let details;
        let label;
        let duration;
        let glyph;
        let mut meta = Vec::new();
        match item {
            Item::Process(id, task) => {
                label = task.command();
                duration = match task.outcome() {
                    Some((reason, exit, ms)) => {
                        if matches!(reason, Reason::Stopped | Reason::SessionClosed) {
                            glyph = icon("x", 13., theme.muted).into_any_element();
                            meta.push(tt("session.tasks.stopped").to_owned());
                        } else if exit != 0 {
                            glyph = icon("x", 13., theme.bad).into_any_element();
                            meta.push(format_tt("process.status.exitCode", &[&exit]));
                        } else {
                            glyph = icon("check", 13., theme.ok).into_any_element();
                        }
                        elapsed(ms, true)
                    }
                    None => {
                        glyph = spinner(key.clone(), 13., theme.accent).into_any_element();
                        time(task.started(), "")
                    }
                };
                details = open.then(|| self.process(id, task, session, theme, cx));
            }
            Item::Agent(agent) => {
                label = &agent.name;
                duration = time(&agent.started_at, &agent.finished_at);
                glyph = if active {
                    meta.extend([agent.team.clone(), agent.r#type.clone()]);
                    meta.push(if agent.state() != SubagentState::Running {
                        tt("common.status.queued").into()
                    } else if agent.current_tool.is_empty() {
                        agent.model.clone()
                    } else {
                        agent.current_tool.clone()
                    });
                    icon("ai", 13., theme.accent)
                } else {
                    let ok = agent.state() == SubagentState::Finished;
                    if !ok {
                        meta.push(super::agents::state(agent.state()).into());
                    }
                    meta.push(format_tt("agents.usage.toolCalls", &[&agent.tool_calls]));
                    icon(
                        if ok { "check" } else { "x" },
                        13.,
                        if ok { theme.ok } else { theme.bad },
                    )
                }
                .into_any_element();
                details = self.agent_details(agent, open, theme, cx);
            }
        }
        header = header
            .tooltip(tooltip(label.to_owned()))
            .child(glyph)
            .child(
                div()
                    .min_w_0()
                    .flex_1()
                    .truncate()
                    .text_color(if active { theme.strong } else { theme.text })
                    .child(label.to_owned()),
            )
            .children(
                meta.into_iter()
                    .filter(|part| !part.is_empty())
                    .map(|part| div().min_w_0().truncate().text_size(px(11.)).child(part)),
            )
            .child(div().flex_none().text_size(px(11.5)).child(duration));
        panel(theme)
            .flex_none()
            .child(
                row()
                    .h(px(if active { 38. } else { 34. }))
                    .gap(px(8.))
                    .pr(px(8.))
                    .pl(px(10.))
                    .text_color(theme.muted)
                    .child(header)
                    .when(active && self.writable(session), |row| {
                        row.child(self.stop_button(target, theme, cx))
                    }),
            )
            .children(details)
    }

    pub(super) fn stop_button(
        &self,
        target: Target,
        theme: Theme,
        cx: &Context<Self>,
    ) -> AnyElement {
        let label = if matches!(target, Target::Agent(_)) {
            tt("session.agents.stop")
        } else {
            tt("common.action.stop")
        };
        let busy = self.stop.loading() || self.pending.is_some() || self.stopped.contains(&target);
        icon_button(
            SharedString::from(format!("stop-{target:?}")),
            "stop",
            if busy {
                tt("common.status.loading")
            } else {
                label
            },
            theme,
        )
        .size(12.)
        .hit_size(24.)
        .disabled(busy)
        .on_click(
            cx.listener(move |this, _, window, cx| this.confirm_stop(target.clone(), window, cx)),
        )
        .into_any_element()
    }

    fn process(
        &self,
        id: &str,
        task: Run<'_>,
        session: &Session,
        theme: Theme,
        cx: &Context<Self>,
    ) -> Div {
        let mut meta = vec![home(session.info().map_or("", |info| info.cwd.as_str()))];
        if task.running() {
            if task.pid() > 0 {
                meta.push(format!("pid {}", task.pid()));
            }
            if let Some(port) = port(task.tail) {
                meta.push(format!(":{port}"));
            }
        } else if !task.path().is_empty() {
            meta.push(task.path().into());
        }
        let mut view = column()
            .border_t_1()
            .border_color(theme.line)
            .pt(px(8.))
            .pr(px(10.))
            .pb(px(10.))
            .pl(px(31.))
            .gap(px(6.))
            .text_size(px(11.5))
            .text_color(theme.muted)
            .child(
                meta.into_iter()
                    .filter(|value| !value.is_empty())
                    .collect::<Vec<_>>()
                    .join(" · "),
            );
        if !task.tail.is_empty() {
            view = view.child(output(tail(task.tail).to_owned(), theme, cx));
        }
        if task.running() {
            let writable = self.writable(session);
            let terminal = session.caught_up()
                && !session.ended()
                && session
                    .info()
                    .is_some_and(|info| crate::pane::available(Pane::Terminal, info));
            let sending = self.share.result.loading();
            let current = self.share.task.as_deref() == Some(id);
            let id = id.to_owned();
            view = view.child(
                row()
                    .id(SharedString::from(format!("task-actions-{id}")))
                    .flex_wrap()
                    .gap(px(6.))
                    .child(
                        div()
                            .id("terminal")
                            .when(!terminal, |view| {
                                view.tooltip(tooltip(tt("session.tasks.terminalUnavailable")))
                            })
                            .child(
                                button("open", tt("session.tasks.openTerminal"), theme)
                                    .disabled(!terminal)
                                    .on_click(cx.listener(|this, _, window, cx| {
                                        this.context.open_pane(Pane::Terminal, window, cx)
                                    })),
                            ),
                    )
                    .when(!task.tail.trim().is_empty(), |actions| {
                        let label = if current && sending {
                            tt("common.status.loading")
                        } else {
                            tt("session.tasks.sendOutput")
                        };
                        let send = button("share", label, theme)
                            .disabled(!writable || sending)
                            .on_click(cx.listener(move |this, _, _, cx| this.send_output(&id, cx)));
                        actions.child(
                            div()
                                .id("send-output")
                                .when(!writable, |view| {
                                    view.tooltip(tooltip(tt("session.status.readOnly")))
                                })
                                .child(send),
                        )
                    }),
            );
        }
        if self.share.task.as_deref() == Some(id)
            && let Some(error) = self.share.result.error()
        {
            view = view.child(
                div()
                    .text_color(theme.bad)
                    .child(format!("{} · {error}", tt("session.tasks.sendFailed"))),
            );
        }
        view
    }
}

pub(super) fn output(text: String, theme: Theme, cx: &Context<Activity>) -> Div {
    div()
        .font_family(mono(cx))
        .text_size(px(11.5))
        .line_height(px(18.4))
        .text_color(theme.muted)
        .bg(theme.ground)
        .border_1()
        .border_color(theme.line)
        .px(px(8.))
        .py(px(6.))
        .child(text)
}

pub(super) fn tail(text: &str) -> &str {
    let text = text.trim_end_matches('\n');
    text.rmatch_indices('\n')
        .nth(7)
        .map_or(text, |(offset, _)| &text[offset + 1..])
}

pub(super) fn port(text: &str) -> Option<&str> {
    text.split("localhost:").skip(1).find_map(|part| {
        let n = part.bytes().take_while(u8::is_ascii_digit).count();
        (n > 0).then_some(&part[..n])
    })
}

pub(super) fn home(path: &str) -> String {
    for root in ["/Users/", "/home/"] {
        if let Some(value) = path.strip_prefix(root)
            && !value.is_empty()
            && !value.starts_with('/')
        {
            return value
                .find('/')
                .map_or_else(|| "~".to_string(), |n| format!("~{}", &value[n..]));
        }
    }
    path.into()
}

fn time(start: &str, end: &str) -> String {
    let Ok(start) = DateTime::parse_from_rfc3339(start) else {
        return String::new();
    };
    let end = DateTime::parse_from_rfc3339(end).map_or_else(
        |_| Utc::now().timestamp_millis(),
        |dt| dt.timestamp_millis(),
    );
    elapsed(end.saturating_sub(start.timestamp_millis()), false)
}

pub(super) fn elapsed(ms: i64, short: bool) -> String {
    let ms = ms.max(0) as u64;
    if short && ms < 10_000 && !ms.is_multiple_of(1000) {
        let tenths = (ms + 50) / 100;
        return duration::seconds(format_args!("{}.{}", tenths / 10, tenths % 10));
    }
    duration::elapsed(ms)
}
