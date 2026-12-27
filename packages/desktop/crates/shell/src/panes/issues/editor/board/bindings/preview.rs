//! A preview follows its binding even when stages are reordered.
use super::{Field, Issues};
use crate::panes::resource::Resource;
use gpui::{App, Context, Div, Entity, Subscription, prelude::*};
use harness_actions::Service;
use harness_input::{Changed, TextInput};
use harness_locales::tt;
use harness_ui::{button, pane};
use harness_wire::harness::{
    agent::v1::{ListLocalTrackerFieldsRequest, SearchLocalTrackerIssuesRequest},
    library::v1::{
        ListConnectionFieldsRequest, SearchConnectionIssuesRequest, TrackerConnection,
        TrackerConnectionRef, TrackerConnectionScope,
    },
};

#[derive(Clone, Copy)]
pub(super) enum Mode {
    Query,
    Fields,
}

impl Mode {
    async fn read(
        self,
        service: Service,
        connection: TrackerConnectionRef,
        term: String,
    ) -> Result<Vec<String>, String> {
        let scope = connection.scope();
        let connection_id = connection.id;
        match self {
            Self::Query => {
                let query = term;
                let rows = match scope {
                    TrackerConnectionScope::Device => {
                        service
                            .search_local_tracker_issues(SearchLocalTrackerIssuesRequest {
                                connection_id,
                                query,
                                ..Default::default()
                            })
                            .await?
                            .issues
                    }
                    TrackerConnectionScope::Admin => {
                        service
                            .search_connection_issues(SearchConnectionIssuesRequest {
                                connection_id,
                                query,
                                ..Default::default()
                            })
                            .await?
                            .issues
                    }
                    TrackerConnectionScope::Unspecified => {
                        return Err(tt("issues.binding.unavailable").into());
                    }
                };
                Ok(rows.into_iter().map(|issue| issue.id).collect())
            }
            Self::Fields => {
                let project = term;
                let rows = match scope {
                    TrackerConnectionScope::Device => {
                        service
                            .list_local_tracker_fields(ListLocalTrackerFieldsRequest {
                                connection_id,
                                project,
                            })
                            .await?
                            .fields
                    }
                    TrackerConnectionScope::Admin => {
                        service
                            .list_connection_fields(ListConnectionFieldsRequest {
                                connection_id,
                                project,
                            })
                            .await?
                            .fields
                    }
                    TrackerConnectionScope::Unspecified => {
                        return Err(tt("issues.binding.unavailable").into());
                    }
                };
                Ok(rows.into_iter().map(|field| field.name).collect())
            }
        }
    }
}

fn known(connection: &TrackerConnectionRef, items: &[TrackerConnection]) -> bool {
    !connection.id.is_empty()
        && connection.scope() != TrackerConnectionScope::Unspecified
        && items
            .iter()
            .any(|item| item.id == connection.id && item.scope == connection.scope)
}

pub(super) struct Preview {
    mode: Mode,
    term: Entity<TextInput>,
    results: Entity<Resource<Vec<String>>>,
    _changes: Subscription,
    _watch: Subscription,
}

fn invalidate(results: &Entity<Resource<Vec<String>>>, cx: &mut App) {
    results.update(cx, |results, cx| {
        results.clear();
        cx.notify();
    });
}

impl Preview {
    pub(super) fn new(mode: Mode, term: &Field, cx: &mut Context<Issues>) -> Self {
        let results = cx.new(|_| Resource::<Vec<String>>::default());
        let current = results.clone();
        Self {
            mode,
            term: term.input.clone(),
            _changes: cx.subscribe(&term.input, move |_, _, _: &Changed, cx| {
                invalidate(&current, cx);
            }),
            _watch: cx.observe(&results, |_, _, cx| cx.notify()),
            results,
        }
    }

    pub(super) fn clear(&self, cx: &mut App) {
        invalidate(&self.results, cx);
    }

    pub(super) fn suggestions<'a>(&'a self, cx: &'a App) -> Option<&'a [String]> {
        self.results
            .read(cx)
            .data()
            .filter(|rows| !rows.is_empty())
            .map(Vec::as_slice)
    }

    pub(super) fn render(
        &self,
        body: Div,
        connection: Option<&TrackerConnectionRef>,
        items: &[TrackerConnection],
        cx: &Context<Issues>,
    ) -> Div {
        let mode = self.mode;
        let title = match mode {
            Mode::Query => tt("trackers.action.test"),
            Mode::Fields => tt("issues.binding.loadFields"),
        };
        let connection = connection
            .filter(|reference| known(reference, items))
            .cloned();
        let term = self.term.clone();
        let results = self.results.clone();
        let state = self.results.read(cx);
        let disabled = connection.is_none()
            || state.loading()
            || term.read(cx).composing()
            || term.read(cx).value().trim().is_empty();
        let body = body.child(
            button("binding-preview", title)
                .disabled(disabled)
                .on_click(cx.listener(move |this, _, _, cx| {
                    let Some(reference) = connection.clone() else {
                        return;
                    };
                    let input = term.read(cx);
                    if input.composing()
                        || input.value().trim().is_empty()
                        || results.read(cx).loading()
                    {
                        return;
                    }
                    let task = mode.read(
                        this.ctx.service.clone(),
                        reference,
                        input.value().trim().to_owned(),
                    );
                    results.update(cx, |result, cx| result.load(cx, |owner| owner, task));
                })),
        );
        if let Some(error) = state.error() {
            return body.child(pane::error(error.to_owned()));
        }
        match state.data() {
            Some(rows) if rows.is_empty() => body.child(tt("issues.list.empty")),
            Some(rows) if matches!(mode, Mode::Query) => body.child(rows.join(", ")),
            _ => body,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preview_rejects_missing_or_same_id_connections_from_another_scope() {
        let mut reference = TrackerConnectionRef {
            id: "tracker".into(),
            scope: TrackerConnectionScope::Device as i32,
        };
        let connections = [TrackerConnection {
            id: "tracker".into(),
            scope: TrackerConnectionScope::Admin as i32,
            ..Default::default()
        }];
        assert!(!known(&reference, &connections));
        reference.scope = TrackerConnectionScope::Admin as i32;
        assert!(known(&reference, &connections));
        reference.id.clear();
        assert!(!known(&reference, &connections));
    }
}
