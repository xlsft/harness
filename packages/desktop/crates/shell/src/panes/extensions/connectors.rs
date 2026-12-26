use gpui::{AnyElement, Context, Div, Rgba, SharedString, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, column, icon, list_action, pane, row, tooltip};
use harness_wire::harness::{
    agent::v1::{InspectMcpServerRequest, ListMcpServersResponse, McpServerEntry, McpServerState},
    mcp::v1::{Server, Transport},
};

use super::{Extensions, Listing, Tab};

fn state_label(state: McpServerState, theme: Theme) -> (&'static str, Rgba) {
    match state {
        McpServerState::Ready => (tt("Ready"), theme.ok),
        McpServerState::Disabled => (tt("Off"), theme.muted),
        McpServerState::NeedsTrust => (tt("Folder not trusted"), theme.muted),
        McpServerState::NeedsApproval => (tt("Needs your approval"), theme.bad),
        McpServerState::Denied => (tt("Not allowed here"), theme.muted),
        McpServerState::NeedsAuth => (tt("Needs sign-in"), theme.bad),
        McpServerState::Unavailable => (tt("Unavailable"), theme.bad),
        McpServerState::Unspecified => (tt("Unknown"), theme.muted),
    }
}

impl Extensions {
    pub(super) fn entry(&self, id: &str) -> Option<&McpServerEntry> {
        let Listing::Connectors(list) = self.listing.data()? else {
            return None;
        };
        list.servers.iter().find(|entry| {
            entry
                .server
                .as_ref()
                .is_some_and(|s| s.id == id && !id.is_empty())
        })
    }

    pub(super) fn select(&mut self, id: &str, cx: &mut Context<Self>) {
        if self.save.loading() {
            return;
        }
        let Some(state) = self.entry(id).map(McpServerEntry::state) else {
            return;
        };
        self.selected = Some(id.to_owned());
        self.removal = None;
        self.inspection.clear();
        self.login.clear();
        self.save.clear();
        cx.notify();
        // Inspection may start a local process. Listing connectors never inspects them.
        if state != McpServerState::Ready {
            return;
        }
        let service = self.ctx.service.clone();
        let request = InspectMcpServerRequest {
            server_id: id.to_owned(),
            folder: self.folder.clone(),
        };
        self.inspection
            .load(cx, |this| &mut this.inspection, async move {
                service.inspect_mcp_server(request).await
            });
    }

    pub(super) fn connectors(
        &self,
        data: &ListMcpServersResponse,
        theme: Theme,
        cx: &Context<Self>,
    ) -> AnyElement {
        let mut body = pane::body("mcp-servers", theme);
        if !data.registry_error.is_empty() {
            body = body.child(
                div()
                    .text_color(theme.warn)
                    .child(tt("Could not load account connectors.")),
            );
        }
        if !data.project_root.is_empty() {
            body = body
                .child(pane::section(tt("In this project"), theme))
                .child(pane::caption(
                    data.project_root.clone(),
                    if data.project_trusted {
                        ""
                    } else {
                        tt("Folder not trusted")
                    },
                    theme,
                ));
        }
        if !data.project_error.is_empty() {
            body = body.child(
                div()
                    .text_color(theme.warn)
                    .child(tt("Could not load project connectors.")),
            );
        }
        if !data.servers.iter().any(|entry| entry.server.is_some()) {
            return body
                .child(pane::empty("box", Tab::Connectors.empty(), "", theme))
                .into_any_element();
        }
        for entry in &data.servers {
            let Some(server) = entry.server.as_ref() else {
                continue;
            };
            let selected = self.selected.as_ref() == Some(&server.id);
            let id = server.id.clone();
            let (status, color) = state_label(entry.state(), theme);
            let glyph = if server.transport() == Transport::Stdio {
                "term"
            } else {
                "globe"
            };
            let item = pane::item(SharedString::from(format!("mcp-server-{id}")), theme)
                .h(px(44.))
                .tooltip(tooltip(format!("{} {}", server.name, entry.state_detail)))
                .when(selected, |view| view.bg(theme.raised))
                .child(icon(glyph, 14., theme.muted))
                .child(pane::caption(
                    server.name.clone(),
                    entry.managed_by.clone(),
                    theme,
                ))
                .child(div().text_size(px(12.)).text_color(color).child(status))
                .child(icon(
                    if selected { "down" } else { "right" },
                    12.,
                    theme.muted,
                ));
            body = body.child(item.when(!self.save.loading() && !id.is_empty(), |view| {
                list_action(view, theme).on_click(cx.listener(move |this, _, _, cx| {
                    if this.save.loading() {
                        return;
                    }
                    if this.selected.as_ref() == Some(&id) {
                        this.selected = None;
                        this.removal = None;
                        this.inspection.clear();
                        this.login.clear();
                        this.save.clear();
                        cx.notify();
                    } else {
                        this.select(&id, cx);
                    }
                }))
            }));
            if selected {
                body = body.child(self.details(entry, server, theme, cx));
            }
        }
        body.into_any_element()
    }

    fn details(
        &self,
        entry: &McpServerEntry,
        server: &Server,
        theme: Theme,
        cx: &Context<Self>,
    ) -> Div {
        let mut view = column()
            .flex_none()
            .min_w_0()
            .p_2()
            .gap(px(6.))
            .text_size(px(12.))
            .text_color(theme.muted)
            .child(entry.launch_summary.clone())
            .when(!entry.state_detail.is_empty(), |v| {
                v.child(entry.state_detail.clone())
            })
            .child(self.actions(entry, server, theme, cx));
        if let Some(auth) = server.auth.as_ref().filter(|a| !a.account.is_empty()) {
            view = view.child(format_tt("Signed in as {0}.", &[&auth.account]));
        }
        if self.inspection.loading() {
            return view.child(pane::loading(theme));
        }
        let inspection = self.inspection.data();
        if let Some(error) = self.inspection.error().or_else(|| {
            inspection
                .filter(|i| !i.error.is_empty() || !i.connected)
                .map(|_| tt("Could not connect to the server."))
        }) {
            let id = server.id.clone();
            view = view.child(pane::retry(
                error.to_owned(),
                theme,
                cx.listener(move |this, _, _, cx| this.select(&id, cx)),
            ));
        }
        let Some(info) = inspection else {
            return view;
        };
        if !info.server_name.is_empty() {
            view = view.child(format_tt(
                "Reports itself as {0} {1}.",
                &[&info.server_name, &info.server_version],
            ));
        }
        if !info.tools.is_empty() {
            view = view.child(
                row()
                    .child(pane::section(tt("Tools"), theme))
                    .child(div().flex_1())
                    .child(tt("Whole server"))
                    .gap(px(6.))
                    .child(self.rules(entry, server, None, theme, cx)),
            );
            for tool in &info.tools {
                let title = if tool.title.is_empty() {
                    &tool.name
                } else {
                    &tool.title
                };
                view = view.child(
                    row()
                        .gap(px(8.))
                        .child(pane::caption(
                            title.clone(),
                            tool.description.clone(),
                            theme,
                        ))
                        .child(self.rules(entry, server, Some(tool), theme, cx)),
                );
            }
        }
        if !info.prompts.is_empty() {
            view = view.child(pane::section(tt("Prompts"), theme));
            for prompt in &info.prompts {
                let command = format_tt("/mcp__{0}__{1}", &[&server.name, &prompt.name]);
                view = view.child(pane::caption(command, prompt.description.clone(), theme));
            }
        }
        if !info.resources.is_empty() {
            view = view.child(pane::section(tt("Resources"), theme));
            for resource in &info.resources {
                let uri = if resource.uri.is_empty() {
                    &resource.uri_template
                } else {
                    &resource.uri
                };
                view = view.child(pane::caption(
                    uri.clone(),
                    resource.description.clone(),
                    theme,
                ));
            }
        }
        view
    }
}
