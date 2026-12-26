mod secrets;
mod values;

use gpui::{App, Context, Div, Entity, Window, prelude::*, px};
use harness_input::{Changed, TextInput};
use harness_links::browser_address;
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, button, menu_item, pane, row};
use harness_wire::harness::{
    agent::v1::{
        ConnectorRequiredValue, CreateMcpServerRequest, McpServerSource, UpdateMcpServerRequest,
    },
    mcp::v1::{Server, Transport},
};
use secrets::Secrets;

use super::{Extensions, Listing};

pub(super) struct Form {
    base: Server,
    secrets: Secrets,
    required: Vec<ConnectorRequiredValue>,
    advanced: bool,
    require_confirmation: bool,
    env: Entity<TextInput>,
    headers: Entity<TextInput>,
    helper: Entity<TextInput>,
    timeout: Entity<TextInput>,
    limit: Entity<TextInput>,
    allowed: Entity<TextInput>,
    denied: Entity<TextInput>,
    client_id: Entity<TextInput>,
    scopes: Entity<TextInput>,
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
    pub(super) fn requirements(
        &mut self,
        values: &[ConnectorRequiredValue],
        window: &mut Window,
        cx: &mut Context<Extensions>,
    ) {
        self.required = values.to_owned();
        for value in values.iter().filter(|v| v.secret) {
            self.secrets.add(&value.name, window, cx);
        }
    }

    fn server(&self, cx: &App) -> Option<Server> {
        let read = |field: &Entity<TextInput>| {
            let input = field.read(cx);
            (!input.composing()).then(|| input.value().trim().to_owned())
        };
        let mut server = self.base.clone();
        server.name = read(&self.name)?;
        if server.name.is_empty() {
            return None;
        }
        server.transport = self.transport as i32;
        server.always_load = self.always_load;
        server.tool_timeout_ms = values::timeout_ms(&read(&self.timeout)?)?;
        server.max_output_chars = values::output_limit(&read(&self.limit)?)?;
        server.allowed_tools = values::words(&read(&self.allowed)?);
        server.denied_tools = values::words(&read(&self.denied)?);
        if self.transport == Transport::Stdio {
            server.remote = None;
            let config = server.stdio.get_or_insert_default();
            config.command = read(&self.command)?;
            if config.command.is_empty() {
                return None;
            }
            let args = read(&self.arguments)?;
            if args != config.args.join("\n").trim() {
                config.args = args
                    .lines()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_owned)
                    .collect();
            }
            config.env = values::pairs(&read(&self.env)?, false)?;
        } else {
            server.stdio = None;
            let config = server.remote.get_or_insert_default();
            config.url = read(&self.address)?;
            if !valid_url(&config.url, self.transport) {
                return None;
            }
            config.headers = values::pairs(&read(&self.headers)?, true)?;
            config.headers_helper = if self.source == McpServerSource::Device {
                read(&self.helper)?
            } else {
                String::new()
            };
            config.requires_user_interaction = self.require_confirmation;
            let client_id = read(&self.client_id)?;
            let scopes = values::words(&read(&self.scopes)?);
            if client_id.is_empty()
                && scopes.is_empty()
                && config
                    .oauth
                    .as_ref()
                    .is_none_or(|v| v.authorization_server.is_empty())
            {
                config.oauth = None;
            } else {
                let oauth = config.oauth.get_or_insert_default();
                oauth.client_id = client_id;
                oauth.scopes = scopes;
            }
        }
        Some(server)
    }
}

impl Extensions {
    pub(super) fn add(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.configure(
            Server {
                transport: Transport::Stdio as i32,
                enabled: true,
                ..Default::default()
            },
            McpServerSource::Device,
            window,
            cx,
        )
    }

    pub(super) fn edit(&mut self, id: &str, window: &mut Window, cx: &mut Context<Self>) {
        let Some(entry) = self
            .entry(id)
            .filter(|entry| entry.can_edit && self.selected.as_deref() == Some(id))
        else {
            return;
        };
        if let Some(server) = entry.server.clone() {
            self.configure(server, entry.source(), window, cx);
        }
    }

    pub(super) fn configure(
        &mut self,
        base: Server,
        source: McpServerSource,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if self.save.loading() || self.form.is_some() {
            return;
        }
        self.login.clear();
        self.inspection.clear();
        self.save.clear();
        self.selected = None;
        self.removal = None;
        let mut watch = Vec::new();
        let mut input = |value: &str, multiline: bool| {
            let field = cx.new(|cx| {
                let mut field = if multiline {
                    TextInput::new("", window, cx)
                } else {
                    TextInput::single_line("", window, cx)
                };
                field.set_value(value, window, cx);
                field
            });
            watch.push(cx.subscribe(&field, |_, _, _: &Changed, cx| cx.notify()));
            field
        };
        let local = base.stdio.clone().unwrap_or_default();
        let remote = base.remote.clone().unwrap_or_default();
        let oauth = remote.oauth.unwrap_or_default();
        self.form = Some(Form {
            name: input(&base.name, false),
            command: input(&local.command, false),
            arguments: input(&local.args.join("\n"), true),
            env: input(&values::lines(&local.env, "="), true),
            address: input(&remote.url, false),
            headers: input(&values::lines(&remote.headers, ": "), true),
            helper: input(&remote.headers_helper, false),
            timeout: input(
                &if base.tool_timeout_ms == 0 {
                    String::new()
                } else {
                    (base.tool_timeout_ms as f64 / 1000.).to_string()
                },
                false,
            ),
            limit: input(
                &if base.max_output_chars == 0 {
                    String::new()
                } else {
                    base.max_output_chars.to_string()
                },
                false,
            ),
            allowed: input(&base.allowed_tools.join(" "), false),
            denied: input(&base.denied_tools.join(" "), false),
            client_id: input(&oauth.client_id, false),
            scopes: input(&oauth.scopes.join(" "), false),
            require_confirmation: remote.requires_user_interaction,
            advanced: false,
            secrets: Secrets::default(),
            required: Vec::new(),
            transport: base.transport(),
            source,
            always_load: base.always_load,
            base,
            _watch: watch,
        });
        cx.notify();
    }

    fn connector_admin(&self) -> bool {
        match self.listing.data() {
            Some(Listing::Connectors(data)) => data.can_manage_org,
            Some(Listing::Discover(_)) => self.catalog.admin.data() == Some(&true),
            _ => false,
        }
    }

    fn submit_server(&mut self, cx: &mut Context<Self>) {
        let Some(form) = &self.form else {
            return;
        };
        let admin = self.connector_admin();
        if self.save.loading()
            || !destinations(form.transport, admin).any(|(s, _)| s == form.source)
        {
            return;
        }
        let Some(server) = form.server(cx) else {
            return;
        };
        let Some(secrets) = form.secrets.changes(cx) else {
            return;
        };
        if !server.id.is_empty() {
            if self
                .entry(&server.id)
                .is_some_and(|entry| entry.can_edit && entry.source() == form.source)
            {
                self.update_server(
                    UpdateMcpServerRequest {
                        base_version: server.version,
                        server: Some(server),
                        secrets: Some(secrets),
                    },
                    cx,
                );
            }
            return;
        }
        let service = self.ctx.service.clone();
        let request = CreateMcpServerRequest {
            source: form.source as i32,
            server: Some(server),
            secrets: Some(secrets),
        };
        self.mutate(async move { service.create_mcp_server(request).await }, cx);
    }

    pub(super) fn editor(
        &self,
        form: &Form,
        theme: Theme,
        cx: &Context<Self>,
    ) -> gpui::Stateful<Div> {
        let admin = self.connector_admin();
        let transport = transports()
            .into_iter()
            .find(|(t, _)| *t == form.transport)
            .map_or("", |(_, label)| label);
        let destination = destinations(form.transport, admin)
            .find(|(s, _)| *s == form.source)
            .map_or("", |(_, label)| label);
        let busy = self.save.loading();
        let editing = !form.base.id.is_empty();
        let title = if editing {
            format_tt("extensions.server.editTitle", &[&form.base.name])
        } else {
            tt("extensions.server.createTitle").to_owned()
        };
        let submit = if editing {
            tt("common.action.save")
        } else {
            tt("extensions.server.add")
        };
        let mut editor = pane::body("create-connector", theme)
            .gap(px(10.))
            .child(pane::section(title, theme))
            .children(
                form.required
                    .iter()
                    .map(|v| pane::caption(v.name.clone(), v.description.clone(), theme)),
            )
            .child(pane::field(
                tt("common.field.name"),
                form.name.clone(),
                theme,
            ))
            .child(pane::setting(
                tt("extensions.server.transport"),
                pane::select_menu("connector-transport", transport, theme)
                    .disabled(busy)
                    .items(
                        transports()
                            .into_iter()
                            .filter(|(t, _)| {
                                !editing || destinations(*t, admin).any(|(s, _)| s == form.source)
                            })
                            .map(|(value, label)| {
                                menu_item(label).selected(value == form.transport).on_click(
                                    cx.listener(move |this, _, _, cx| {
                                        let Some(form) = &mut this.form else {
                                            return;
                                        };
                                        form.transport = value;
                                        if !destinations(value, admin)
                                            .any(|(s, _)| s == form.source)
                                        {
                                            form.source = if value == Transport::Ws {
                                                McpServerSource::Account
                                            } else {
                                                McpServerSource::Device
                                            };
                                        }
                                        cx.notify();
                                    }),
                                )
                            }),
                    ),
                theme,
            ))
            .child(pane::field(
                tt("extensions.scope.label"),
                pane::select_menu("connector-scope", destination, theme)
                    .disabled(busy || editing)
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
                ))
                .child(pane::field(
                    tt("extensions.server.env"),
                    form.env.clone(),
                    theme,
                ));
        } else {
            editor = editor
                .child(pane::field(
                    tt("common.field.url"),
                    form.address.clone(),
                    theme,
                ))
                .child(pane::field(
                    tt("extensions.server.headers"),
                    form.headers.clone(),
                    theme,
                ))
                .when(form.source == McpServerSource::Device, |view| {
                    view.child(pane::field(
                        tt("extensions.server.headersHelper"),
                        form.helper.clone(),
                        theme,
                    ))
                });
        }
        editor = editor.child(self.secret_fields(form, theme, cx)).child(
            button(
                "more-connector-options",
                if form.advanced {
                    tt("extensions.server.less")
                } else {
                    tt("extensions.server.more")
                },
                theme,
            )
            .on_click(cx.listener(|this, _, _, cx| {
                if let Some(form) = &mut this.form {
                    form.advanced = !form.advanced;
                    cx.notify();
                }
            })),
        );
        if form.advanced {
            let label = tt("extensions.server.alwaysLoadTools");
            editor = editor.child(pane::setting(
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
            ));
            for (label, field) in [
                (tt("extensions.server.timeout"), &form.timeout),
                (tt("extensions.server.maxChars"), &form.limit),
                (tt("extensions.server.allowedTools"), &form.allowed),
                (tt("extensions.server.deniedTools"), &form.denied),
            ] {
                editor = editor.child(pane::field(label, field.clone(), theme));
            }
            if form.transport != Transport::Stdio {
                let label = tt("extensions.server.interaction");
                editor = editor
                    .child(pane::setting(
                        label,
                        pane::switch(
                            "connector-interaction",
                            label,
                            form.require_confirmation,
                            theme,
                        )
                        .disabled(busy)
                        .on_click(cx.listener(|this, _, _, cx| {
                            if let Some(form) = &mut this.form {
                                form.require_confirmation = !form.require_confirmation;
                                cx.notify();
                            }
                        })),
                        theme,
                    ))
                    .child(pane::field(
                        tt("extensions.server.clientId"),
                        form.client_id.clone(),
                        theme,
                    ))
                    .child(pane::field(
                        tt("extensions.server.scopes"),
                        form.scopes.clone(),
                        theme,
                    ));
            }
        }
        editor.child(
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
                    pane::select_menu("add-connector", submit, theme)
                        .disabled(
                            busy || form.server(cx).is_none() || form.secrets.changes(cx).is_none(),
                        )
                        .item(
                            menu_item(submit)
                                .description(format_tt(
                                    "extensions.connectors.confirmUpdate",
                                    &[&form.name.read(cx).value()],
                                ))
                                .on_click(cx.listener(|this, _, _, cx| this.submit_server(cx))),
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
