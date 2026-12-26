//! Compare sibling attempts using the same change viewer as the active session.
mod status;
#[cfg(test)]
mod tests;
mod view;

use std::{
    collections::{HashMap, HashSet},
    sync::{Arc, RwLock},
};

use super::{Pane, PaneContext, Shell, resource::Resource};
use gpui::{AnyView, App, Context, Task, Window, prelude::*};
use harness_locales::tt;
use harness_session::Session;
use harness_wire::harness::agent::v1::{
    Attempt, AttemptGroup, AttemptState, DiscardAttemptsRequest, KeepAttemptRequest,
    ListSessionsRequest, SessionInfo, WatchAttemptGroupRequest,
};

pub(super) fn open(ctx: PaneContext, window: &mut Window, cx: &mut App) -> AnyView {
    cx.new(|cx| {
        let mut view = Comparison {
            ctx,
            group: None,
            diffs: HashMap::new(),
            expanded: HashSet::new(),
            reader: None,
            error: None,
            mutation: Resource::default(),
            confirm: false,
        };
        view.watch(window, cx);
        view
    })
    .into()
}

struct Comparison {
    ctx: PaneContext,
    group: Option<AttemptGroup>,
    diffs: HashMap<String, AnyView>,
    expanded: HashSet<i32>,
    reader: Option<Task<()>>,
    error: Option<String>,
    mutation: Resource<()>,
    confirm: bool,
}

fn shown(group: &AttemptGroup) -> impl Iterator<Item = &Attempt> + Clone {
    group
        .attempts
        .iter()
        .filter(|a| a.state() != AttemptState::Discarded)
}

fn can_keep(attempt: &Attempt) -> bool {
    !attempt.kept
        && !attempt.session_id.is_empty()
        && !matches!(
            attempt.state(),
            AttemptState::Discarded | AttemptState::Discarding
        )
}

fn can_discard(group: &AttemptGroup) -> bool {
    group.kept_index >= 0
        && shown(group).any(|a| a.kept && a.index == group.kept_index)
        && shown(group).any(|a| !a.kept)
        && shown(group).all(|a| matches!(a.state(), AttemptState::Idle | AttemptState::Failed))
}

fn selection(a: &Attempt) -> (i32, bool, &str, &str) {
    (a.index, a.kept, &a.branch, &a.session_id)
}

fn same_selection(old: &AttemptGroup, new: &AttemptGroup) -> bool {
    old.kept_index == new.kept_index
        && can_discard(new)
        && shown(old).map(selection).eq(shown(new).map(selection))
}

impl Comparison {
    fn watch(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(id) = self.ctx.section.clone().filter(|id| !id.is_empty()) else {
            return;
        };
        self.group = None;
        self.error = None;
        self.confirm = false;
        self.diffs.clear();
        self.expanded.clear();
        self.mutation.clear();
        let service = self.ctx.service.clone();
        self.reader = Some(cx.spawn_in(window, async move |view, cx| {
            let result: Result<(), String> = async {
                let mut stream = service
                    .watch_attempt_group(WatchAttemptGroupRequest { id: id.clone() })
                    .await?;
                while let Some(response) = stream.next().await? {
                    let Some(group) = response.group.filter(|g| g.id == id) else {
                        continue;
                    };
                    let Ok(missing) =
                        view.update_in(cx, |this, window, cx| this.receive(group, window, cx))
                    else {
                        return Ok(());
                    };
                    if missing {
                        let response = service
                            .list_sessions(ListSessionsRequest::default())
                            .await?;
                        if view
                            .update_in(cx, |this, window, cx| {
                                for info in response.sessions {
                                    this.attach(info, window, cx);
                                }
                                cx.notify();
                            })
                            .is_err()
                        {
                            return Ok(());
                        }
                    }
                }
                Ok(())
            }
            .await;
            let _ = view.update(cx, |this, cx| {
                this.error = Some(
                    result
                        .err()
                        .unwrap_or_else(|| tt("connection.error.closed").into()),
                );
                this.confirm = false;
                cx.notify();
            });
        }));
        cx.notify();
    }

    fn receive(
        &mut self,
        group: AttemptGroup,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> bool {
        self.confirm &= self
            .group
            .as_ref()
            .is_some_and(|old| same_selection(old, &group));
        self.diffs
            .retain(|id, _| shown(&group).any(|a| &a.session_id == id));
        self.expanded
            .retain(|index| shown(&group).any(|a| a.index == *index));
        let ids: Vec<_> = shown(&group)
            .filter(|a| !a.session_id.is_empty() && !self.diffs.contains_key(&a.session_id))
            .map(|a| a.session_id.clone())
            .collect();
        self.group = Some(group);
        let mut missing = false;
        for id in ids {
            let info = self
                .ctx
                .shell
                .upgrade()
                .and_then(|shell| shell.read(cx).sessions.get(&id).cloned());
            if let Some(info) = info {
                self.attach(info, window, cx);
            } else {
                missing = true;
            }
        }
        cx.notify();
        missing
    }

    fn attach(&mut self, info: SessionInfo, window: &mut Window, cx: &mut Context<Self>) {
        if info.remote
            || info.id.is_empty()
            || self.diffs.contains_key(&info.id)
            || !self
                .group
                .as_ref()
                .is_some_and(|g| shown(g).any(|a| a.session_id == info.id))
        {
            return;
        }
        let id = info.id.clone();
        let ctx = PaneContext {
            session: Some(Arc::new(RwLock::new(Session::from_info(info)))),
            session_id: id.clone(),
            section: None,
            ..self.ctx.clone()
        };
        self.diffs.insert(id, ctx.changes(window, cx));
    }

    fn mutate(&mut self, index: Option<i32>, cx: &mut Context<Self>) {
        let Some(group) = self.group.as_ref() else {
            return;
        };
        if self.mutation.loading() || self.error.is_some() {
            return;
        }
        match index {
            Some(i) if !shown(group).any(|a| a.index == i && can_keep(a)) => return,
            None if !can_discard(group) => return,
            None if !self.confirm => {
                self.confirm = true;
                cx.notify();
                return;
            }
            _ => {}
        }
        self.confirm = false;
        let service = self.ctx.service.clone();
        let group_id = group.id.clone();
        // The watcher is authoritative. A delayed mutation reply can predate its last event.
        self.mutation
            .refresh(cx, |this| &mut this.mutation, async move {
                if let Some(index) = index {
                    service
                        .keep_attempt(KeepAttemptRequest { group_id, index })
                        .await?;
                } else {
                    service
                        .discard_attempts(DiscardAttemptsRequest { group_id })
                        .await?;
                }
                Ok(())
            });
    }
}
