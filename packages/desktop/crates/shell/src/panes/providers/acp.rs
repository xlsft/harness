//! ACP installation and authentication stay scoped to the selected agent.
use super::*;
use agent::{AcpAgent, AcpAuthState, AcpModelsStatus, AuthenticateAcpAgentResponse};
use harness_ui::copy_button;

fn can_install(agent: &AcpAgent) -> bool {
    agent.available && (!agent.installed || agent.update_available)
}

fn status(agent: &AcpAgent) -> &str {
    if !agent.available {
        return &agent.unavailable_reason;
    }
    if !agent.installed {
        return &agent.latest_version;
    }
    match agent.auth_state() {
        AcpAuthState::Required => tt("providers.acp.required"),
        AcpAuthState::Authenticated => tt("providers.acp.signedIn"),
        _ => tt("tools.wait.ready"),
    }
}

impl Providers {
    fn selected_agent(&self) -> Option<&AcpAgent> {
        let Catalog::Acp(data) = self.catalog.data()? else {
            return None;
        };
        let id = self.selected.as_deref()?;
        data.agents.iter().find(|a| a.id == id)
    }

    fn install(&mut self, cx: &mut Context<Self>) {
        if self.busy() {
            return;
        }
        let Some(agent) = self.selected_agent().filter(|a| can_install(a)) else {
            return;
        };
        let agent_id = agent.id.clone();
        let update = agent.installed;
        self.login.clear();
        let service = self.ctx.service.clone();
        if update {
            self.transfer(
                async move {
                    service
                        .update_acp_agent(agent::UpdateAcpAgentRequest { agent_id })
                        .await
                },
                |response| response.progress.map(install_progress),
                cx,
            );
        } else {
            self.transfer(
                async move {
                    service
                        .install_acp_agent(agent::InstallAcpAgentRequest { agent_id })
                        .await
                },
                |response| Some(install_progress(response)),
                cx,
            );
        }
    }

    pub(super) fn uninstall(&mut self, cx: &mut Context<Self>) {
        let Some(agent) = self.selected_agent().filter(|a| a.installed) else {
            return;
        };
        let request = agent::UninstallAcpAgentRequest {
            agent_id: agent.id.clone(),
        };
        self.login.clear();
        let service = self.ctx.service.clone();
        self.mutate(
            async move { service.uninstall_acp_agent(request).await },
            cx,
        );
    }

    fn authenticate(&mut self, method: Option<&str>, cx: &mut Context<Self>) {
        if self.busy() {
            return;
        }
        let Some(agent) = self
            .selected_agent()
            .filter(|a| a.installed && a.available && a.auth_state() == AcpAuthState::Required)
        else {
            return;
        };
        if method.is_some_and(|id| !agent.auth_methods.iter().any(|m| m.id == id)) {
            return;
        }
        let request = agent::AuthenticateAcpAgentRequest {
            agent_id: agent.id.clone(),
            method_id: method.unwrap_or_default().into(),
            verify: method.is_none(),
            ..Default::default()
        };
        if method.is_some() {
            self.login.clear();
        }
        let service = self.ctx.service.clone();
        self.login.refresh_then(
            cx,
            |this| &mut this.login,
            async move {
                let result = service.authenticate_acp_agent(request).await?;
                if !result.authenticated && result.terminal.is_none() && result.env_vars.is_empty()
                {
                    return Err(tt("providers.acp.verify").into());
                }
                Ok(result)
            },
            |this, cx| {
                if this.login.data().is_some_and(|result| result.authenticated) {
                    this.login.clear();
                    this.load(true, cx);
                }
            },
        );
    }

    pub(super) fn acp(
        &self,
        mut body: Stateful<Div>,
        data: &agent::ListAcpAgentsResponse,
        query: &str,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> Stateful<Div> {
        if let Some(agent) = self.selected_agent() {
            return self.agent_details(body, agent, theme, cx);
        }
        if !data.registry_error.is_empty() {
            body = body.child(
                div()
                    .text_color(theme.warn)
                    .child(tt("providers.acp.offline")),
            );
        }
        let mut empty = true;
        for installed in [true, false] {
            for agent in data.agents.iter().filter(|a| {
                a.installed == installed
                    && [&a.name, &a.id, &a.description]
                        .iter()
                        .any(|s| s.to_lowercase().contains(query))
            }) {
                empty = false;
                body = body.child(self.entry(&agent.id, &agent.name, "agent", "", theme, cx));
            }
        }
        body.when(empty, |body| {
            body.child(pane::empty(
                "search",
                tt("providers.search.noMatches"),
                "",
                theme,
            ))
        })
    }

    fn agent_details(
        &self,
        mut body: Stateful<Div>,
        a: &AcpAgent,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> Stateful<Div> {
        body = body
            .child(Self::header("agent", &a.name, status(a), theme))
            .child(div().text_color(theme.muted).child(a.description.clone()));
        if self.save.loading() {
            return body.child(self.transfer_status(a.name.clone(), theme, cx));
        }
        if !a.installed || a.update_available {
            let label = if a.installed {
                format_tt("providers.acp.update", &[&a.latest_version])
            } else {
                tt("providers.acp.install").to_owned()
            };
            body = body.child(
                button("install", label, theme)
                    .primary()
                    .disabled(self.busy() || !can_install(a))
                    .on_click(cx.listener(|this, _, _, cx| this.install(cx))),
            );
        }
        if !a.installed {
            return body;
        }
        body = body.child(pane::section(a.installed_version.clone(), theme));
        if a.available && a.auth_state() == AcpAuthState::Required {
            body = body.child(pane::section(tt("providers.acp.signIn"), theme));
            for (index, method) in a.auth_methods.iter().enumerate() {
                let id = method.id.clone();
                let name = if method.kind() == agent::acp_auth_method::Kind::Terminal {
                    format_tt("providers.acp.terminal", &[&method.name])
                } else {
                    method.name.clone()
                };
                body = body.child(
                    button(("auth", index), name, theme)
                        .disabled(self.busy())
                        .on_click(
                            cx.listener(move |this, _, _, cx| this.authenticate(Some(&id), cx)),
                        ),
                );
            }
            if let Some(error) = self.login.error() {
                body = body.child(pane::error(error.to_owned(), theme));
            }
            if let Some(login) = self.login.data() {
                body = self.instructions(body, login, theme, cx);
            }
        }
        match a.models_status() {
            AcpModelsStatus::Probing => body = body.child(tt("providers.acp.probing")),
            AcpModelsStatus::Failed => {
                body = body.child(pane::error(tt("providers.acp.failed"), theme))
            }
            _ => {}
        }
        for model in &a.models {
            body = body.child(self.model(&model.name, model.description.clone(), theme));
        }
        if let Some(limits) = &a.limits {
            if !limits.plan_name.is_empty() {
                body = body.child(pane::section(
                    format_tt("providers.acp.plan", &[&limits.plan_name]),
                    theme,
                ));
            }
            for limit in &limits.windows {
                body = body.child(pane::setting(
                    limit.label.clone(),
                    div().child(format!("{:.0}% {}", limit.used_percent, limit.resets_at)),
                    theme,
                ));
            }
        }
        body.child(self.remove(a.name.clone(), Change::Uninstall, theme, cx))
    }

    fn instructions(
        &self,
        mut body: Stateful<Div>,
        login: &AuthenticateAcpAgentResponse,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> Stateful<Div> {
        if let Some(command) = login.terminal.as_ref().filter(|c| !c.shell_line.is_empty()) {
            let line = command.shell_line.clone();
            body = body.child(tt("providers.acp.run")).child(
                row()
                    .child(div().flex_1().child(line.clone()))
                    .child(copy_button(
                        "copy-login",
                        "copy",
                        tt("common.action.copy"),
                        theme,
                        move || line.clone(),
                    )),
            );
        }
        if !login.env_vars.is_empty() {
            body = body.child(format_tt(
                "providers.acp.environment",
                &[&login.env_vars.join(", ")],
            ));
        }
        body.child(
            button("verify", tt("diagnostics.health.retry"), theme)
                .disabled(self.busy())
                .on_click(cx.listener(|this, _, _, cx| this.authenticate(None, cx))),
        )
    }
}

fn install_progress(event: agent::InstallAcpAgentResponse) -> (bool, i64, i64, String) {
    (
        event.done,
        event.bytes_done,
        event.bytes_total,
        event.message,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn installation_is_available_only_for_supported_new_or_outdated_agents() {
        let mut agent = AcpAgent::default();
        assert!(!can_install(&agent));
        agent.available = true;
        assert!(can_install(&agent));
        agent.installed = true;
        assert!(!can_install(&agent));
        agent.update_available = true;
        assert!(can_install(&agent));
        agent.available = false;
        assert!(!can_install(&agent));
    }
}
