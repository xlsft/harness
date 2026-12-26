use gpui::{AnyElement, Context, Div, Rgba, SharedString, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, column, icon, list_action, pane, row, tooltip};
use harness_wire::harness::{
    agent::v1::{
        ConnectorStatus, ExtensionConnector, InspectMcpServerRequest,
        ListExtensionConnectorsResponse, McpServerEntry, McpServerState,
    },
    mcp::v1::Server,
};

use super::{Extensions, Listing, Tab};

fn state_label(state: ConnectorStatus, theme: Theme) -> (&'static str, Rgba) {
    match state {
        ConnectorStatus::Connected => (tt("common.status.connected"), theme.ok),
        ConnectorStatus::InSessions => (tt("extensions.connection.inSession"), theme.muted),
        ConnectorStatus::Off => (tt("common.status.off"), theme.muted),
        ConnectorStatus::NeedsTrust => (tt("workspace.trust.untrustedFolder"), theme.muted),
        ConnectorStatus::NeedsApproval => (tt("extensions.connection.needsApproval"), theme.warn),
        ConnectorStatus::Blocked => (tt("hooks.status.policyBlocked"), theme.muted),
        ConnectorStatus::NeedsSignIn => (
            tt("extensions.connectors.status.signInRequired"),
            theme.warn,
        ),
        ConnectorStatus::Error => (tt("common.status.error"), theme.bad),
        ConnectorStatus::Unspecified => (tt("common.status.unknown"), theme.muted),
    }
}

fn provenance(connector: &ExtensionConnector) -> String {
    let mut providers = Vec::new();
    for provider in &connector.providers {
        let name = provider.plugin_name.as_str();
        if !name.is_empty() && !providers.contains(&name) {
            providers.push(name);
        }
    }
    match providers.split_last() {
        None => connector.badges.join(", "),
        Some((name, [])) => format_tt("extensions.source.plugin", &[name]),
        Some((last, others)) => format_tt(
            "extensions.source.multiplePlugins",
            &[&others.join(", "), last],
        ),
    }
}

impl Extensions {
    pub(super) fn entry(&self, id: &str) -> Option<&McpServerEntry> {
        let Listing::Connectors(list) = self.listing.data()? else {
            return None;
        };
        list.connectors
            .iter()
            .filter_map(|connector| connector.entry.as_ref())
            .find(|entry| {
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
        data: &ListExtensionConnectorsResponse,
        theme: Theme,
        cx: &Context<Self>,
    ) -> AnyElement {
        let mut body = pane::body("mcp-servers", theme);
        if !data.registry_error.is_empty() {
            body = body.child(
                div()
                    .text_color(theme.warn)
                    .child(tt("extensions.connectors.accountLoadError")),
            );
        }
        if !data.project_root.is_empty() {
            body = body
                .child(pane::section(
                    tt("extensions.connectors.projectScope"),
                    theme,
                ))
                .child(pane::caption(
                    data.project_root.clone(),
                    if data.project_trusted {
                        ""
                    } else {
                        tt("workspace.trust.untrustedFolder")
                    },
                    theme,
                ));
        }
        if !data.project_error.is_empty() {
            body = body.child(
                div()
                    .text_color(theme.warn)
                    .child(tt("extensions.connectors.projectLoadError")),
            );
        }
        if data.connectors.is_empty() {
            return body
                .child(pane::empty("box", Tab::Connectors.empty(), "", theme))
                .into_any_element();
        }
        for connector in &data.connectors {
            let managed = connector
                .entry
                .as_ref()
                .and_then(|entry| Some((entry, entry.server.as_ref()?)));
            let id = managed.map_or_else(String::new, |(_, server)| server.id.clone());
            let selected = self.selected.as_ref() == Some(&id);
            let (status, color) = state_label(connector.status(), theme);
            let glyph = if connector.remote { "globe" } else { "term" };
            let item = pane::item(
                SharedString::from(format!("mcp-server-{}", connector.id)),
                theme,
            )
            .h(px(44.))
            .tooltip(tooltip(format!(
                "{} {} {}",
                connector.name, connector.endpoint, connector.status_detail
            )))
            .when(selected, |view| view.bg(theme.raised))
            .child(icon(glyph, 14., theme.muted))
            .child(pane::caption(
                connector.name.clone(),
                provenance(connector),
                theme,
            ))
            .child(div().text_size(px(12.)).text_color(color).child(status))
            .when(managed.is_some(), |item| {
                item.child(icon(
                    if selected { "down" } else { "right" },
                    12.,
                    theme.muted,
                ))
            });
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
            if selected && let Some((entry, server)) = managed {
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
            view = view.child(format_tt(
                "extensions.connectors.identity",
                &[&auth.account],
            ));
        }
        if self.inspection.loading() {
            return view.child(pane::loading(theme));
        }
        let inspection = self.inspection.data();
        if let Some(error) = self.inspection.error().or_else(|| {
            inspection
                .filter(|i| !i.error.is_empty() || !i.connected)
                .map(|_| tt("extensions.connectors.connectionError"))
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
                "extensions.connectors.serverVersion",
                &[&info.server_name, &info.server_version],
            ));
        }
        if !info.tools.is_empty() {
            view = view.child(
                row()
                    .child(pane::section(tt("tools.catalog.title"), theme))
                    .child(div().flex_1())
                    .child(tt("extensions.permissions.serverScope"))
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
            view = view.child(pane::section(tt("extensions.connectors.prompts"), theme));
            for prompt in &info.prompts {
                let command = format_tt(
                    "extensions.connectors.promptCommand",
                    &[&server.name, &prompt.name],
                );
                view = view.child(pane::caption(command, prompt.description.clone(), theme));
            }
        }
        if !info.resources.is_empty() {
            view = view.child(pane::section(tt("extensions.resources.title"), theme));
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

#[cfg(test)]
mod tests {
    use super::*;
    use harness_wire::harness::agent::v1::ConnectorProvider;
    #[test]
    fn folded_plugin_endpoints_display_each_provider_once() {
        let mut connector = ExtensionConnector {
            badges: vec!["Device".into()],
            ..Default::default()
        };
        assert_eq!(provenance(&connector), "Device");
        connector.providers = ["A", "B", "A"]
            .map(|value| ConnectorProvider {
                plugin_name: value.into(),
                ..Default::default()
            })
            .into();
        assert_eq!(provenance(&connector), "Provided by the A and B plugins");
    }
}
