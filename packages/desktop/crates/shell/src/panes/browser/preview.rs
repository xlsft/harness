//! Dev servers publish no events, so the visible preview bar owns their refresh cycle.

use super::{PaneContext, Resource};
use gpui::{App, Context, Entity, Render, Task, Timer, Window, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_ui::{
    LoaderSize, Theme, button, column, icon, loading_mark, menu, menu_item, mono, pane, row,
    tooltip,
};
use harness_wire::harness::agent::v1::{
    GetPreviewLogsRequest, GetPreviewLogsResponse, ListPreviewServersRequest,
    ListPreviewServersResponse, PreviewServer, StopPreviewServerRequest, StopPreviewServerResponse,
    preview_server::Status,
};
use std::time::Duration;

const PREVIEW_REFRESH: Duration = Duration::from_secs(3);

pub(super) struct Preview {
    ctx: PaneContext,
    list: Resource<ListPreviewServersResponse>,
    stop: Resource<StopPreviewServerResponse>,
    logs: Resource<GetPreviewLogsResponse>,
    filter: GetPreviewLogsRequest,
    _refresh: Task<()>,
}

fn visible(server: &PreviewServer) -> bool {
    !matches!(server.status(), Status::Stopped | Status::Unspecified)
}

impl Preview {
    pub(super) fn new(ctx: PaneContext, cx: &mut App) -> Entity<Self> {
        cx.new(|cx: &mut Context<Self>| {
            let mut pane = Self {
                filter: GetPreviewLogsRequest {
                    session_id: ctx.session_id.clone(),
                    ..Default::default()
                },
                ctx,
                list: Resource::default(),
                stop: Resource::default(),
                logs: Resource::default(),
                _refresh: cx.spawn(async |pane, cx| {
                    loop {
                        Timer::after(PREVIEW_REFRESH).await;
                        if pane.update(cx, |pane, cx| pane.refresh(cx)).is_err() {
                            break;
                        }
                    }
                }),
            };
            pane.refresh(cx);
            pane
        })
    }

    fn refresh(&mut self, cx: &mut Context<Self>) {
        if self.list.loading() || self.stop.loading() {
            return;
        }
        let ctx = self.ctx.clone();
        self.list.refresh_then(
            cx,
            |this| &mut this.list,
            async move {
                ctx.service
                    .list_preview_servers(ListPreviewServersRequest {
                        session_id: ctx.session_id,
                    })
                    .await
            },
            |this, cx| this.read_logs(cx),
        );
    }

    fn read_logs(&mut self, cx: &mut Context<Self>) {
        if self.filter.server_id.is_empty() {
            return;
        }
        if !self.list.data().is_some_and(|res| {
            res.servers
                .iter()
                .any(|server| visible(server) && server.server_id == self.filter.server_id)
        }) {
            self.filter.server_id.clear();
            self.logs.clear();
            return;
        }
        if !self.logs.loading() {
            let service = self.ctx.service.clone();
            let request = self.filter.clone();
            self.logs.refresh(cx, |this| &mut this.logs, async move {
                service.get_preview_logs(request).await
            });
        }
    }

    fn select(&mut self, id: String, errors_only: bool, cx: &mut Context<Self>) {
        self.filter.server_id = id;
        self.filter.errors_only = errors_only;
        self.logs.clear();
        self.read_logs(cx);
        cx.notify();
    }

    fn stop(&mut self, server_id: String, cx: &mut Context<Self>) {
        if self.stop.loading() {
            return;
        }
        let ctx = self.ctx.clone();
        self.list.cancel();
        self.stop.load_then(
            cx,
            |this| &mut this.stop,
            async move {
                ctx.service
                    .stop_preview_server(StopPreviewServerRequest {
                        session_id: ctx.session_id,
                        server_id,
                    })
                    .await
            },
            |this, cx| this.refresh(cx),
        );
    }

    fn server(&self, index: usize, server: &PreviewServer, cx: &Context<Self>) -> impl IntoElement {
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
        pane::item(("preview", index))
            .tooltip(tooltip(server.command_line.clone()))
            .child(icon("term", 13., color))
            .child(
                div()
                    .min_w_0()
                    .truncate()
                    .text_color(theme.strong)
                    .child(server.name.clone()),
            )
            .child(format!(":{}", server.port))
            .child(div().flex_1().truncate().child(label))
            .child(
                button(("logs", index), tt("browser.preview.logs"))
                    .selected(active)
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.select(
                            if active { String::new() } else { id.clone() },
                            this.filter.errors_only,
                            cx,
                        )
                    })),
            )
            .when(
                matches!(server.status(), Status::Running | Status::Starting),
                |view| {
                    let id = server.server_id.clone();
                    view.child(
                        menu(
                            ("stop-preview", index),
                            div().text_color(theme.bad).child(tt("common.action.stop")),
                        )
                        .disabled(self.stop.loading())
                        .item(
                            menu_item(tt("browser.preview.confirmStop"))
                                .danger()
                                .on_click(
                                    cx.listener(move |this, _, _, cx| this.stop(id.clone(), cx)),
                                ),
                        ),
                    )
                },
            )
    }
}

impl Render for Preview {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::current();

        let servers = self
            .list
            .data()
            .map_or(&[][..], |response| &response.servers[..]);
        let error = self
            .stop
            .error()
            .or(self.logs.error())
            .or(self.list.error());
        let mut bar = column()
            .flex_none()
            .min_w_0()
            .bg(theme.surface)
            .text_size(px(12.))
            .text_color(theme.muted)
            .children(
                servers
                    .iter()
                    .filter(|s| visible(s))
                    .enumerate()
                    .map(|(index, server)| self.server(index, server, cx)),
            )
            .when(self.stop.loading(), |bar| {
                bar.child(loading_mark("stopping-preview", LoaderSize::Inline))
            })
            .when_some(error, |bar, error| bar.child(pane::error(error.to_owned())));
        if !self.filter.server_id.is_empty() {
            let lines = self
                .logs
                .data()
                .map(|logs| logs.lines.join("\n"))
                .unwrap_or_default();
            bar = bar
                .child(
                    row().px(px(12.)).child(
                        button("errors", tt("browser.preview.errorsOnly"))
                            .selected(self.filter.errors_only)
                            .on_click(cx.listener(|this, _, _, cx| {
                                this.select(
                                    this.filter.server_id.clone(),
                                    !this.filter.errors_only,
                                    cx,
                                )
                            })),
                    ),
                )
                .child(
                    div()
                        .id("preview-logs")
                        .max_h(px(200.))
                        .overflow_y_scroll()
                        .px(px(12.))
                        .pb(px(8.))
                        .font_family(mono(cx))
                        .text_size(px(11.5))
                        .line_height(px(16.7))
                        .text_color(theme.strong)
                        .child(if !lines.is_empty() {
                            lines.into_any_element()
                        } else if self.logs.loading() {
                            harness_ui::loading_row(
                                "preview-logs-loading",
                                tt("common.status.loading"),
                            )
                            .into_any_element()
                        } else {
                            tt("browser.preview.emptyLogs").into_any_element()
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
