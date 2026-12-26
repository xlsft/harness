use gpui::{Context, Div, SharedString, prelude::*};
use harness_input::Confirmation;
use harness_locales::{format_tt, tt};
use harness_ui::{Menu, Theme, button, column, menu_item, pane, row};
use harness_wire::harness::{
    agent::v1::{
        DeleteMcpServerRequest, McpServerEntry, McpServerSource, McpServerState, McpToolInfo,
        SetMcpServerApprovalRequest, SetMcpToolRuleRequest, UpdateMcpServerRequest,
    },
    mcp::v1::{ApprovalState, RevokeAuthRequest, Server},
};

use super::Extensions;

#[derive(Clone, Copy, PartialEq, Eq)]
enum Action {
    Approve,
    Deny,
    Revoke,
    Edit,
    Toggle,
    Remove,
    SignIn,
    SignOut,
}

impl Action {
    fn available(self, entry: &McpServerEntry) -> bool {
        match self {
            Self::Approve => matches!(
                entry.state(),
                McpServerState::NeedsApproval | McpServerState::Denied
            ),
            Self::Deny => entry.state() == McpServerState::NeedsApproval,
            Self::Revoke => {
                entry.source() == McpServerSource::Project
                    && entry.approval() == ApprovalState::Approved
            }
            Self::Edit | Self::Toggle => entry.can_edit,
            Self::Remove => entry.can_remove,
            Self::SignIn => super::auth::can_sign_in(entry),
            Self::SignOut => super::auth::can_sign_out(entry),
        }
    }

    fn label(self, server: &Server) -> &'static str {
        match self {
            Self::Approve => tt("permissions.action.allow"),
            Self::Deny => tt("permissions.action.deny"),
            Self::Revoke => tt("extensions.connectors.revokeTrust"),
            Self::Edit => tt("common.action.edit"),
            Self::Toggle if server.enabled => tt("common.action.disable"),
            Self::Toggle => tt("common.action.enable"),
            Self::Remove => tt("common.action.remove"),
            Self::SignIn if super::auth::connected(server) => tt("common.action.reconnect"),
            Self::SignIn => tt("account.action.signIn"),
            Self::SignOut => tt("account.signOut"),
        }
    }
}

fn toggle(mut server: Server) -> UpdateMcpServerRequest {
    server.enabled = !server.enabled;
    UpdateMcpServerRequest {
        base_version: server.version,
        server: Some(server),
        secrets: Some(Default::default()),
    }
}

fn rule_request(
    entry: &McpServerEntry,
    tool: Option<&McpToolInfo>,
    rule: &str,
) -> Option<SetMcpToolRuleRequest> {
    let server = entry.server.as_ref()?;
    if entry.state() != McpServerState::Ready
        || server.name.is_empty()
        || tool.is_some_and(|t| t.name.is_empty())
    {
        return None;
    }
    Some(SetMcpToolRuleRequest {
        server: server.name.clone(),
        tool: tool.map_or_else(String::new, |t| t.name.clone()),
        rule: rule.to_owned(),
        device_local: entry.source() == McpServerSource::Device,
    })
}

impl Extensions {
    pub(super) fn actions(
        &self,
        entry: &McpServerEntry,
        server: &Server,
        cx: &Context<Self>,
    ) -> Div {
        let theme = Theme::current();

        if self.login.loading() {
            return row()
                .gap(gpui::px(6.))
                .child(harness_ui::loading_row(
                    "mcp-login",
                    tt("auth.device.waiting"),
                ))
                .child(
                    button("cancel-login", tt("common.action.cancel")).on_click(cx.listener(
                        |this, _, _, cx| {
                            this.login.clear();
                            cx.notify();
                        },
                    )),
                );
        }
        if let Some(confirmation) = &self.removal {
            let id = server.id.clone();
            return column()
                .gap(gpui::px(6.))
                .child(format_tt(
                    "extensions.connectors.confirmRemoval",
                    &[&server.name],
                ))
                .child(confirmation.field())
                .child(
                    row()
                        .gap(gpui::px(6.))
                        .child(
                            button("cancel-removal", tt("common.action.cancel"))
                                .disabled(self.save.loading())
                                .on_click(cx.listener(|this, _, _, cx| {
                                    this.removal = None;
                                    cx.notify();
                                })),
                        )
                        .child(
                            button("remove-connector", tt("common.action.remove"))
                                .color(theme.bad)
                                .disabled(self.save.loading() || !confirmation.valid(cx))
                                .on_click(cx.listener(move |this, _, _, cx| {
                                    this.change(&id, Action::Remove, cx)
                                })),
                        ),
                );
        }
        let actions = [
            Action::Approve,
            Action::Deny,
            Action::Revoke,
            Action::SignIn,
            Action::SignOut,
            Action::Edit,
            Action::Toggle,
            Action::Remove,
        ];
        let mut items = actions
            .into_iter()
            .filter(|action| action.available(entry))
            .peekable();
        if items.peek().is_none() {
            return row();
        }
        row().child(
            pane::select_menu(
                SharedString::from(format!("mcp-actions-{}", server.id)),
                tt("common.action.menu"),
            )
            .disabled(self.save.loading())
            .items(items.map(|action| {
                let id = server.id.clone();
                let item = menu_item(action.label(server));
                if action == Action::Edit {
                    return item.on_click(
                        cx.listener(move |this, _, window, cx| this.edit(&id, window, cx)),
                    );
                }
                if action == Action::Remove {
                    let name = server.name.clone();
                    return item
                        .danger()
                        .on_click(cx.listener(move |this, _, window, cx| {
                            if this.selected.as_ref() == Some(&id) && !this.save.loading() {
                                this.removal = Some(Confirmation::new(name.clone(), window, cx));
                                cx.notify();
                            }
                        }));
                }
                item.confirm(format_tt(
                    "extensions.connectors.confirmUpdate",
                    &[&server.name],
                ))
                .on_click(cx.listener(move |this, _, _, cx| this.change(&id, action, cx)))
            })),
        )
    }

    pub(super) fn update_server(
        &mut self,
        request: UpdateMcpServerRequest,
        cx: &mut Context<Self>,
    ) {
        let service = self.ctx.service.clone();
        self.mutate(
            async move {
                let result = service.update_mcp_server(request).await?;
                if result.conflict.is_some() {
                    return Err(tt("extensions.connectors.versionConflict").into());
                }
                Ok(())
            },
            cx,
        );
    }

    fn change(&mut self, id: &str, action: Action, cx: &mut Context<Self>) {
        if self.login.loading() || self.save.loading() || self.selected.as_deref() != Some(id) {
            return;
        }
        let Some(entry) = self.entry(id).filter(|entry| action.available(entry)) else {
            return;
        };
        let Some(server) = entry.server.as_ref() else {
            return;
        };
        if action == Action::Remove
            && !self.removal.as_ref().is_some_and(|confirmation| {
                confirmation.target() == server.name && confirmation.valid(cx)
            })
        {
            return;
        }
        let service = self.ctx.service.clone();
        let server_id = id.to_owned();
        match action {
            Action::SignIn => self.sign_in(server_id, cx),
            Action::SignOut => self.mutate(
                async move { service.revoke_auth(RevokeAuthRequest { server_id }).await },
                cx,
            ),
            Action::Remove => self.mutate(
                async move {
                    service
                        .delete_mcp_server(DeleteMcpServerRequest { server_id })
                        .await
                },
                cx,
            ),
            Action::Edit => {}
            Action::Toggle => self.update_server(toggle(server.clone()), cx),
            Action::Approve | Action::Deny | Action::Revoke => {
                let request = SetMcpServerApprovalRequest {
                    server_id,
                    folder: self.folder.clone(),
                    approved: action == Action::Approve,
                };
                self.mutate(
                    async move { service.set_mcp_server_approval(request).await },
                    cx,
                )
            }
        }
    }

    pub(super) fn mutate<T: 'static>(
        &mut self,
        request: impl Future<Output = Result<T, String>> + 'static,
        cx: &mut Context<Self>,
    ) {
        if self.save.loading() || self.login.loading() {
            return;
        }
        self.login.clear();
        self.save.load_then(
            cx,
            |this| &mut this.save,
            async move { request.await.map(drop) },
            |this, cx| this.load(cx),
        );
    }

    pub(super) fn rules(
        &self,
        entry: &McpServerEntry,
        server: &Server,
        tool: Option<&McpToolInfo>,
        cx: &Context<Self>,
    ) -> Menu {
        let options = [
            ("", tt("common.option.default")),
            ("allow", tt("permissions.action.allow")),
            ("ask", tt("permissions.action.ask")),
            ("deny", tt("permissions.action.deny")),
        ];
        let current = tool.map_or("", |t| t.rule.as_str());
        let value = options
            .iter()
            .find(|(rule, _)| *rule == current)
            .map_or(tt("common.option.default"), |(_, label)| *label);
        let name = tool.map_or("", |t| t.name.as_str());
        pane::select_menu(
            SharedString::from(format!("mcp-rule-{}-{name}", server.id)),
            value,
        )
        .disabled(self.save.loading() || self.login.loading())
        .items(options.into_iter().filter_map(|(rule, label)| {
            let request = rule_request(entry, tool, rule)?;
            let id = server.id.clone();
            let target = if name.is_empty() {
                server.name.as_str()
            } else {
                name
            };
            Some(
                menu_item(label)
                    .selected(rule == current)
                    .confirm(format_tt("extensions.connectors.confirmUpdate", &[&target]))
                    .on_click(cx.listener(move |this, _, _, cx| {
                        if this.login.loading()
                            || this.save.loading()
                            || this.selected.as_ref() != Some(&id)
                        {
                            return;
                        }
                        let service = this.ctx.service.clone();
                        let request = request.clone();
                        let id = id.clone();
                        this.save.load_then(
                            cx,
                            |this| &mut this.save,
                            async move { service.set_mcp_tool_rule(request).await.map(|_| ()) },
                            move |this, cx| this.select(&id, cx),
                        );
                    })),
            )
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn approvals_are_gated_by_server_state_and_project_ownership() {
        let mut entry = McpServerEntry {
            state: McpServerState::NeedsTrust as i32,
            ..Default::default()
        };
        assert!(!Action::Approve.available(&entry));
        assert!(!Action::Remove.available(&entry));
        entry.state = McpServerState::NeedsApproval as i32;
        assert!(Action::Approve.available(&entry));
        assert!(Action::Deny.available(&entry));
        entry.state = McpServerState::Denied as i32;
        assert!(Action::Approve.available(&entry));
        assert!(!Action::Deny.available(&entry));
        entry.state = McpServerState::Ready as i32;
        entry.approval = ApprovalState::Approved as i32;
        assert!(!Action::Revoke.available(&entry));
        entry.source = McpServerSource::Project as i32;
        assert!(Action::Revoke.available(&entry));
    }

    #[test]
    fn toggle_preserves_config_and_concurrency_token() {
        let server = Server {
            id: "device".into(),
            enabled: true,
            version: i64::MAX,
            allowed_tools: vec!["read".into()],
            ..Default::default()
        };
        let request = toggle(server.clone());
        assert_eq!(request.base_version, i64::MAX);
        assert_eq!(request.secrets, Some(Default::default()));
        assert_eq!(
            request.server,
            Some(Server {
                enabled: false,
                ..server.clone()
            })
        );
        assert!(server.enabled);
    }

    #[test]
    fn device_rules_stay_local_and_empty_names_cannot_escalate_to_server_rules() {
        let mut entry = McpServerEntry {
            source: McpServerSource::Device as i32,
            state: McpServerState::Ready as i32,
            server: Some(Server {
                name: "docs".into(),
                ..Default::default()
            }),
            ..Default::default()
        };
        let rule = rule_request(&entry, None, "").unwrap();
        assert!(rule.device_local);
        assert_eq!((rule.tool.as_str(), rule.rule.as_str()), ("", ""));
        assert!(rule_request(&entry, Some(&McpToolInfo::default()), "allow").is_none());
        entry.source = McpServerSource::Account as i32;
        let tool = McpToolInfo {
            name: "read".into(),
            ..Default::default()
        };
        let rule = rule_request(&entry, Some(&tool), "ask").unwrap();
        assert!(!rule.device_local);
        assert_eq!(rule.tool, "read");
    }
}
