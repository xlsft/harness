//! Dev servers publish no events, so the visible preview bar owns their refresh cycle.

use super::{PaneContext, Resource};
use gpui::{
    App, Context, Entity, Render, ScrollHandle, SharedString, Task, Window, div, prelude::*, px,
};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, button, column, mono, pane, row, tooltip};
use harness_wire::harness::agent::v1::{
    GetPreviewLogsRequest, GetPreviewLogsResponse, ListPreviewServersRequest,
    ListPreviewServersResponse, PreviewServer, StopPreviewServerRequest, StopPreviewServerResponse,
    preview_server::Status,
};
use std::{collections::HashMap, time::Duration};

// CSS pre-wrap preserves unbreakable segments. GPUI may split one mid-word,
// so reserve its display width independently of the UTF-8 byte count.
fn minimum_columns(line: &str) -> usize {
    let mut start = 0;
    unicode_linebreak::linebreaks(line)
        .map(|(end, _)| {
            let segment = &line[start..end];
            start = end;
            unicode_width::UnicodeWidthStr::width(segment.trim_end_matches([' ', '\t', '\r', '\n']))
        })
        .max()
        .unwrap_or_default()
}

const PREVIEW_FONT_SIZE: f32 = 11.5;
const PREVIEW_LINE_HEIGHT: f32 = PREVIEW_FONT_SIZE * 1.45;
const PREVIEW_REFRESH: Duration = Duration::from_secs(3);
const PREVIEW_FOLLOW_DISTANCE: f32 = 8.;

pub(super) struct Preview {
    ctx: PaneContext,
    list: Resource<ListPreviewServersResponse>,
    stops: HashMap<String, Resource<StopPreviewServerResponse>>,
    logs: Resource<GetPreviewLogsResponse>,
    output: ScrollHandle,
    log_rows: Vec<(usize, SharedString)>,
    filter: GetPreviewLogsRequest,
    poll: Option<Task<()>>,
}

fn visible(server: &PreviewServer) -> bool {
    !matches!(server.status(), Status::Stopped | Status::Unspecified)
}

fn stoppable(server: &PreviewServer) -> bool {
    matches!(server.status(), Status::Running | Status::Starting)
}

impl Preview {
    pub(super) fn new(ctx: PaneContext, cx: &mut App) -> Entity<Self> {
        cx.new(|_| Self {
            filter: GetPreviewLogsRequest {
                session_id: ctx.session_id.clone(),
                ..Default::default()
            },
            ctx,
            list: Resource::default(),
            stops: HashMap::new(),
            logs: Resource::default(),
            output: ScrollHandle::new(),
            log_rows: Vec::new(),
            poll: None,
        })
    }

    pub(super) fn polling(&self) -> bool {
        self.poll.is_some()
    }

    pub(super) fn set_visible(&mut self, visible: bool, cx: &mut Context<Self>) {
        if !visible {
            self.poll = None;
            // Preserve the reader's filter, scroll position and explicit stop operations.
            self.list.cancel();
            self.logs.cancel();
            return;
        }
        if self.polling() {
            return;
        }
        self.poll = Some(cx.spawn(async |pane, cx| {
            loop {
                cx.background_executor().timer(PREVIEW_REFRESH).await;
                if pane.update(cx, |pane, cx| pane.refresh(cx)).is_err() {
                    break;
                }
            }
        }));
        self.refresh(cx);
    }

    fn refresh(&mut self, cx: &mut Context<Self>) {
        if !self.polling() || self.list.loading() {
            return;
        }
        let ctx = self.ctx.clone();
        self.list.refresh_finally(
            cx,
            |this| &mut this.list,
            async move {
                ctx.service
                    .list_preview_servers(ListPreviewServersRequest {
                        session_id: ctx.session_id,
                    })
                    .await
            },
            |this, cx| {
                if let Some(list) = this.list.data() {
                    this.stops.retain(|id, _| {
                        list.servers
                            .iter()
                            .any(|server| &server.server_id == id && stoppable(server))
                    });
                }
                this.read_logs(cx);
            },
        );
    }

    // A confirmed stop supersedes the last successful list even if the next poll fails.
    fn stopped(&self, id: &str) -> bool {
        self.stops
            .get(id)
            .and_then(Resource::data)
            .and_then(|reply| reply.server.as_ref())
            .is_some_and(|server| server.server_id == id && server.status() == Status::Stopped)
    }

    fn shown(&self, server: &PreviewServer) -> bool {
        visible(server) && !self.stopped(&server.server_id)
    }

    fn read_logs(&mut self, cx: &mut Context<Self>) {
        if !self.polling() || self.filter.server_id.is_empty() {
            return;
        }
        if !self.list.data().is_some_and(|res| {
            res.servers
                .iter()
                .any(|server| server.server_id == self.filter.server_id && self.shown(server))
        }) {
            self.filter.server_id.clear();
            self.logs.clear();
            self.log_rows.clear();
            return;
        }
        if !self.logs.loading() {
            let service = self.ctx.service.clone();
            let request = self.filter.clone();
            self.logs.refresh_then(
                cx,
                |this| &mut this.logs,
                async move { service.get_preview_logs(request).await },
                |this, _| {
                    this.log_rows = this
                        .logs
                        .data()
                        .into_iter()
                        .flat_map(|logs| &logs.lines)
                        .map(|line| (minimum_columns(line), SharedString::from(line.clone())))
                        .collect();
                    // Inspect the previous layout at delivery time. The reader may have
                    // scrolled up while the request was in flight.
                    let remaining = this.output.max_offset().height + this.output.offset().y;
                    if remaining < px(PREVIEW_FOLLOW_DISTANCE) {
                        this.output.scroll_to_bottom();
                    }
                },
            );
        }
    }

    fn select(&mut self, id: String, errors_only: bool, cx: &mut Context<Self>) {
        self.filter.server_id = id;
        self.filter.errors_only = errors_only;
        self.output = ScrollHandle::new();
        self.logs.clear();
        self.log_rows.clear();
        self.read_logs(cx);
        cx.notify();
    }

    fn stop(&mut self, server_id: String, cx: &mut Context<Self>) {
        if !self.polling()
            || self.stopped(&server_id)
            || self.stops.get(&server_id).is_some_and(Resource::loading)
            || !self.list.data().is_some_and(|list| {
                list.servers
                    .iter()
                    .any(|server| server.server_id == server_id && stoppable(server))
            })
        {
            return;
        }
        let service = self.ctx.service.clone();
        let request = StopPreviewServerRequest {
            session_id: self.ctx.session_id.clone(),
            server_id: server_id.clone(),
        };
        let slot = server_id.clone();
        self.stops
            .entry(server_id.clone())
            .or_default()
            .load_finally(
                cx,
                move |this| this.stops.entry(slot).or_default(),
                async move { service.stop_preview_server(request).await },
                move |this, cx| {
                    if this.stopped(&server_id) {
                        if this.filter.server_id == server_id {
                            this.select(String::new(), this.filter.errors_only, cx);
                        }
                    } else if this.stops[&server_id].error().is_none() {
                        this.stops.remove(&server_id);
                    }
                    // A poll started before this stop may still report an obsolete process.
                    this.list.cancel();
                    this.refresh(cx);
                },
            );
    }

    fn server(&self, server: &PreviewServer, cx: &Context<Self>) -> impl IntoElement {
        let theme = Theme::current();

        let id = server.server_id.clone();
        let active = self.filter.server_id == id;
        let (color, label) = match server.status() {
            Status::Running => (theme.ok, String::new()),
            Status::Starting => (theme.warn, tt("browser.preview.starting").to_owned()),
            _ => (
                theme.bad,
                format_tt("browser.preview.exitCode", &[&server.exit_code]),
            ),
        };
        let stop = self.stops.get(&id);
        row()
            .id(gpui::SharedString::from(format!("preview-{id}")))
            .debug_selector(|| format!("preview-server-{id}"))
            .flex_none()
            .min_w_0()
            .gap(px(8.))
            .px(px(12.))
            .py(px(4.))
            .tooltip(tooltip(server.command_line.clone()))
            .child(div().flex_none().size(px(6.)).bg(color))
            .child(
                div()
                    .min_w_0()
                    .truncate()
                    .text_color(theme.strong)
                    .child(server.name.clone()),
            )
            .child(format!(":{}", server.port))
            .when(!label.is_empty(), |view| view.child(label))
            .child(div().flex_1())
            .when_some(stop.and_then(Resource::error), |view, error| {
                view.child(
                    div()
                        .min_w_0()
                        .text_color(theme.bad)
                        .child(error.to_owned()),
                )
            })
            .child(
                button("logs", tt("browser.preview.logs"))
                    .size(11.)
                    .hit_size(22.)
                    .selected(active)
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.select(
                            if active { String::new() } else { id.clone() },
                            this.filter.errors_only,
                            cx,
                        )
                    })),
            )
            .when(stoppable(server), |view| {
                let id = server.server_id.clone();
                view.child(
                    button("stop-preview", tt("common.action.stop"))
                        .size(11.)
                        .hit_size(22.)
                        .color(theme.bad)
                        .disabled(stop.is_some_and(Resource::loading))
                        .on_click(cx.listener(move |this, _, _, cx| this.stop(id.clone(), cx))),
                )
            })
    }
}

impl Render for Preview {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::current();

        let servers = self
            .list
            .data()
            .map_or(&[][..], |response| &response.servers[..]);
        let mut bar = column()
            .flex_none()
            .min_w_0()
            .when(servers.iter().any(|s| self.shown(s)), |view| {
                view.border_b_1().border_color(theme.line)
            })
            .bg(theme.surface)
            .text_size(px(12.))
            .text_color(theme.muted)
            .children(
                servers
                    .iter()
                    .filter(|s| self.shown(s))
                    .map(|server| self.server(server, cx)),
            );
        if !self.filter.server_id.is_empty() {
            let family = mono(cx);
            let system = cx.text_system();
            let advance = system
                .ch_advance(
                    system.resolve_font(&gpui::font(family)),
                    px(PREVIEW_FONT_SIZE),
                )
                .unwrap_or(px(PREVIEW_FONT_SIZE * 0.6));
            bar = bar
                .child(
                    pane::checkbox(
                        "errors",
                        tt("browser.preview.errorsOnly"),
                        self.filter.errors_only,
                    )
                    .debug_selector(|| "preview-filter".into())
                    .border_t_1()
                    .border_color(theme.line)
                    .px(px(12.))
                    .py(px(4.))
                    .line_height(px(18.))
                    .on_click(cx.listener(|this, _, _, cx| {
                        this.select(this.filter.server_id.clone(), !this.filter.errors_only, cx)
                    })),
                )
                .when_some(self.logs.error(), |bar, error| {
                    bar.child(
                        div()
                            .debug_selector(|| "preview-log-failure".into())
                            .min_w_0()
                            .flex_none()
                            .px(px(12.))
                            .pb(px(4.))
                            .text_color(theme.bad)
                            .line_height(px(16.))
                            .child(error.to_owned()),
                    )
                })
                .child(
                    column()
                        .id("preview-logs")
                        .debug_selector(|| "preview-log-output".into())
                        .min_w_0()
                        .flex_none()
                        .max_h(px(200.))
                        .overflow_scroll()
                        .track_scroll(&self.output)
                        .px(px(12.))
                        .pb(px(8.))
                        .font_family(family)
                        .text_size(px(PREVIEW_FONT_SIZE))
                        .line_height(px(PREVIEW_LINE_HEIGHT))
                        .text_color(theme.strong)
                        .children(self.log_rows.iter().map(|(columns, text)| {
                            div()
                                .flex_none()
                                .min_w((advance * *columns).ceil())
                                .min_h(px(PREVIEW_LINE_HEIGHT))
                                .child(text.clone())
                        }))
                        .when(self.log_rows.is_empty(), |view| {
                            view.child(tt("browser.preview.emptyLogs"))
                        }),
                );
        }
        bar
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exited_servers_keep_their_logs_but_stopped_servers_disappear() {
        for (status, expected) in [
            (Status::Unspecified, false),
            (Status::Running, true),
            (Status::Starting, true),
            (Status::Exited, true),
            (Status::Stopped, false),
        ] {
            let server = PreviewServer {
                status: status as i32,
                ..Default::default()
            };
            assert_eq!(visible(&server), expected);
        }
    }
}

#[cfg(test)]
#[path = "test/fixtures/preview.rs"]
mod flow;
