use gpui::{App, Context, Div, Entity, Window, prelude::*, px};
use harness_input::{Changed, TextInput};
use harness_links::browser_address;
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, button, menu_item, pane, row};
use harness_wire::harness::{
    agent::v1::{CreateMcpServerRequest, McpServerSource},
    mcp::v1::{RemoteConfig, Server, StdioConfig, Transport},
};

use super::{Extensions, Listing};

pub(super) struct Form {
    name: Entity<TextInput>,
    command: Entity<TextInput>,
    arguments: Entity<TextInput>,
    address: Entity<TextInput>,
    transport: Transport,
    source: McpServerSource,
    always_load: bool,
    _watch: Vec<gpui::Subscription>,
}

fn transports() -> [(Transport, &'static str); 4] {
    [
        (Transport::Stdio, "stdio"),
        (Transport::StreamableHttp, "Streamable HTTP"),
        (Transport::Sse, "SSE"),
        (Transport::Ws, "WebSocket"),
    ]
}

fn destinations(
    transport: Transport,
    admin: bool,
) -> impl Iterator<Item = (McpServerSource, &'static str)> {
    [
        (McpServerSource::Device, tt("extensions.scope.device")),
        (McpServerSource::Account, tt("extensions.scope.account")),
        (McpServerSource::Org, tt("extensions.scope.organization")),
    ]
    .into_iter()
    .filter(move |(source, _)| match source {
        McpServerSource::Device => transport != Transport::Ws,
        McpServerSource::Account => transport != Transport::Stdio,
        McpServerSource::Org => admin,
        _ => false,
    })
}

fn valid_url(address: &str, transport: Transport) -> bool {
    if transport != Transport::Ws {
        return browser_address(address);
    }
    address
        .strip_prefix("wss://")
        .or_else(|| address.strip_prefix("ws://"))
        .is_some_and(|host| browser_address(&format!("https://{host}")))
}

impl Form {
    fn valid(&self, cx: &App) -> bool {
        let name = self.name.read(cx);
        if name.composing() || name.value().trim().is_empty() {
            return false;
        }
        if self.transport == Transport::Stdio {
            let command = self.command.read(cx);
            return !command.composing()
                && !command.value().trim().is_empty()
                && !self.arguments.read(cx).composing();
        }
        let address = self.address.read(cx);
        !address.composing() && valid_url(address.value().trim(), self.transport)
    }

    fn request(&self, cx: &App) -> CreateMcpServerRequest {
        let local = self.transport == Transport::Stdio;
        let server = Server {
            name: self.name.read(cx).value().trim().to_owned(),
            transport: self.transport as i32,
            enabled: true,
            always_load: self.always_load,
            stdio: local.then(|| StdioConfig {
                command: self.command.read(cx).value().trim().to_owned(),
                args: self
                    .arguments
                    .read(cx)
                    .value()
                    .lines()
                    .map(str::trim)
                    .filter(|line| !line.is_empty())
                    .map(str::to_owned)
                    .collect(),
                ..Default::default()
            }),
            remote: (!local).then(|| RemoteConfig {
                url: self.address.read(cx).value().trim().to_owned(),
                ..Default::default()
            }),
            ..Default::default()
        };
        CreateMcpServerRequest {
            source: self.source as i32,
            server: Some(server),
            secrets: Some(Default::default()),
        }
    }
}

impl Extensions {
    pub(super) fn add(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.save.loading()
            || self.form.is_some()
            || !matches!(self.listing.data(), Some(Listing::Connectors(_)))
        {
            return;
        }
        self.login.clear();
        self.inspection.clear();
        self.save.clear();
        self.selected = None;
        self.removal = None;
        let name = cx.new(|cx| TextInput::single_line("", window, cx));
        let command = cx.new(|cx| TextInput::single_line("", window, cx));
        let arguments = cx.new(|cx| TextInput::new("", window, cx));
        let address = cx.new(|cx| TextInput::single_line("https://", window, cx));
        let watch = [&name, &command, &arguments, &address]
            .into_iter()
            .map(|input| cx.subscribe(input, |_, _, _: &Changed, cx| cx.notify()))
            .collect();
        self.form = Some(Form {
            name,
            command,
            arguments,
            address,
            transport: Transport::Stdio,
            source: McpServerSource::Device,
            always_load: false,
            _watch: watch,
        });
        cx.notify();
    }

    fn create(&mut self, cx: &mut Context<Self>) {
        let Some(form) = self.form.as_ref().filter(|form| form.valid(cx)) else {
            return;
        };
        let Some(Listing::Connectors(data)) = self.listing.data() else {
            return;
        };
        if self.save.loading()
            || !destinations(form.transport, data.can_manage_org)
                .any(|(value, _)| value == form.source)
        {
            return;
        }
        let service = self.ctx.service.clone();
        let request = form.request(cx);
        self.mutate(async move { service.create_mcp_server(request).await }, cx);
    }

    pub(super) fn editor(
        &self,
        form: &Form,
        theme: Theme,
        cx: &Context<Self>,
    ) -> gpui::Stateful<Div> {
        let admin =
            matches!(self.listing.data(), Some(Listing::Connectors(data)) if data.can_manage_org);
        let transport = transports()
            .into_iter()
            .find(|(t, _)| *t == form.transport)
            .map_or("", |(_, label)| label);
        let destination = destinations(form.transport, admin)
            .find(|(s, _)| *s == form.source)
            .map_or("", |(_, label)| label);
        let busy = self.save.loading();
        let mut editor = pane::body("create-connector", theme)
            .gap(px(10.))
            .child(pane::section(tt("extensions.server.createTitle"), theme))
            .child(pane::field(
                tt("common.field.name"),
                form.name.clone(),
                theme,
            ))
            .child(pane::setting(
                tt("extensions.server.transport"),
                pane::select_menu("connector-transport", transport, theme)
                    .disabled(busy)
                    .items(transports().map(|(value, label)| {
                        menu_item(label)
                            .selected(value == form.transport)
                            .on_click(cx.listener(move |this, _, _, cx| {
                                let Some(form) = &mut this.form else {
                                    return;
                                };
                                form.transport = value;
                                if !destinations(value, admin).any(|(s, _)| s == form.source) {
                                    form.source = if value == Transport::Ws {
                                        McpServerSource::Account
                                    } else {
                                        McpServerSource::Device
                                    };
                                }
                                cx.notify();
                            }))
                    })),
                theme,
            ))
            .child(pane::field(
                tt("extensions.scope.label"),
                pane::select_menu("connector-scope", destination, theme)
                    .disabled(busy)
                    .items(destinations(form.transport, admin).map(|(value, label)| {
                        menu_item(label)
                            .selected(form.source == value)
                            .on_click(cx.listener(move |this, _, _, cx| {
                                if let Some(form) = &mut this.form {
                                    form.source = value;
                                    cx.notify();
                                }
                            }))
                    })),
                theme,
            ));
        if form.source == McpServerSource::Device {
            editor = editor.child(
                gpui::div()
                    .text_color(theme.warn)
                    .child(tt("extensions.scope.deviceWarning")),
            );
        }
        if form.transport == Transport::Stdio {
            editor = editor
                .child(pane::field(
                    tt("extensions.server.command"),
                    form.command.clone(),
                    theme,
                ))
                .child(pane::field(
                    tt("extensions.server.argumentsHint"),
                    form.arguments.clone(),
                    theme,
                ));
        } else {
            editor = editor.child(pane::field(
                tt("common.field.url"),
                form.address.clone(),
                theme,
            ));
        }
        let label = tt("extensions.server.alwaysLoadTools");
        editor
            .child(pane::setting(
                label,
                pane::switch("connector-load", label, form.always_load, theme)
                    .disabled(busy)
                    .on_click(cx.listener(|this, _, _, cx| {
                        if let Some(form) = &mut this.form {
                            form.always_load = !form.always_load;
                            cx.notify();
                        }
                    })),
                theme,
            ))
            .child(
                row()
                    .gap(px(8.))
                    .child(
                        button("cancel-add", tt("common.action.cancel"), theme)
                            .disabled(busy)
                            .on_click(cx.listener(|this, _, _, cx| {
                                this.form = None;
                                this.save.clear();
                                cx.notify();
                            })),
                    )
                    .child(
                        pane::select_menu("add-connector", tt("extensions.server.add"), theme)
                            .disabled(busy || !form.valid(cx))
                            .item(
                                menu_item(tt("extensions.server.add"))
                                    .description(format_tt(
                                        "extensions.connectors.confirmUpdate",
                                        &[&form.name.read(cx).value()],
                                    ))
                                    .on_click(cx.listener(|this, _, _, cx| this.create(cx))),
                            ),
                    ),
            )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn destinations_follow_transport_and_admin_access() {
        for transport in [
            Transport::Stdio,
            Transport::StreamableHttp,
            Transport::Sse,
            Transport::Ws,
        ] {
            for admin in [false, true] {
                let allowed = |source| destinations(transport, admin).any(|(s, _)| s == source);
                assert_eq!(allowed(McpServerSource::Org), admin);
                assert_eq!(allowed(McpServerSource::Device), transport != Transport::Ws);
                assert_eq!(
                    allowed(McpServerSource::Account),
                    transport != Transport::Stdio
                );
            }
        }
    }

    #[test]
    fn websocket_and_http_addresses_do_not_interchange_or_accept_user_info() {
        assert!(valid_url("wss://example.org/server", Transport::Ws));
        assert!(!valid_url("https://example.org/server", Transport::Ws));
        assert!(!valid_url("wss://name:secret@example.org", Transport::Ws));
        assert!(!valid_url("ws://localhost", Transport::Sse));
    }
}
