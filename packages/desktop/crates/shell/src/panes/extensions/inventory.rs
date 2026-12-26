use gpui::{AnyElement, Context, Div, SharedString, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_ui::{Menu, Theme, button, column, icon, list_action, menu_item, pane, row, tooltip};
use harness_wire::harness::agent::v1::{
    GetSkillDetailRequest, ListExtensionPluginsResponse, ListExtensionSkillsResponse, Plugin,
    PluginContents, PluginStatus, SetPluginApprovalRequest, SetPluginEnabledRequest, SlashCommand,
};
use harness_workspace::slash;

use super::{Extensions, Tab};

pub(super) struct Entry<'a> {
    pub id: &'a str,
    pub title: &'a str,
    pub description: &'a str,
    pub glyph: &'static str,
    pub selected: bool,
}

impl Entry<'_> {
    pub(super) fn render(
        self,
        theme: Theme,
        interactive: bool,
        hint: Option<String>,
        status: Option<Div>,
    ) -> gpui::Stateful<Div> {
        pane::item(SharedString::from(self.id.to_owned()), theme)
            .h(px(44.))
            .tooltip(tooltip(hint.unwrap_or_else(|| {
                format!("{}\n{}", self.title, self.description)
            })))
            .when(self.selected, |view| view.bg(theme.raised))
            .child(icon(self.glyph, 14., theme.muted))
            .child(pane::caption(
                self.title.to_owned(),
                self.description.to_owned(),
                theme,
            ))
            .children(status)
            .when(interactive, |view| {
                list_action(view, theme).child(icon(
                    if self.selected { "down" } else { "right" },
                    12.,
                    theme.muted,
                ))
            })
    }
}

enum Change {
    Toggle(SetPluginEnabledRequest),
    Approval(SetPluginApprovalRequest),
}

impl Extensions {
    fn load_skill(&mut self, request: GetSkillDetailRequest, cx: &mut Context<Self>) {
        let service = self.ctx.service.clone();
        self.skill.load(cx, |this| &mut this.skill, async move {
            service.get_skill_detail(request).await
        });
    }

    pub(super) fn skills(
        &self,
        data: &ListExtensionSkillsResponse,
        theme: Theme,
        cx: &Context<Self>,
    ) -> AnyElement {
        let mut body = pane::body("extension-skills", theme);
        if data.project_skipped_untrusted {
            body = body.child(
                div()
                    .text_color(theme.warn)
                    .child(tt("workspace.trust.untrustedFolder")),
            );
        }
        if !data.policy_note.is_empty() {
            body = body.child(data.policy_note.clone());
        }
        if data.groups.is_empty() && data.waiting.is_empty() {
            return body
                .child(pane::empty("page", Tab::Skills.empty(), "", theme))
                .into_any_element();
        }
        for group in &data.groups {
            body = body.child(pane::section(group.title.clone(), theme));
            for skill in &group.skills {
                let Some(command) = skill.command.as_ref() else {
                    continue;
                };
                let key = format!("skill-{}-{}-{}", group.key, command.name, command.path);
                let selected = self.selected.as_ref() == Some(&key);
                let request = GetSkillDetailRequest {
                    name: command.name.clone(),
                    path: command.path.clone(),
                    cwd: self.folder.clone(),
                };
                let detail = if skill.blocked_by_policy {
                    tt("extensions.skills.blockedByAdmin")
                } else if !command.enabled {
                    tt("common.status.off")
                } else {
                    command.description.as_str()
                };
                let trigger = Entry {
                    id: &key,
                    title: &command.name,
                    description: detail,
                    glyph: "page",
                    selected,
                }
                .render(theme, true, None, None);
                let read = request.clone();
                body = body.child(trigger.on_click(cx.listener(move |this, _, _, cx| {
                    this.skill.clear();
                    this.selected = (!selected).then(|| key.clone());
                    if !selected {
                        this.load_skill(read.clone(), cx);
                    }
                    cx.notify();
                })));
                if selected {
                    body = body.child(self.skill_detail(
                        command,
                        request,
                        !skill.blocked_by_policy,
                        theme,
                        cx,
                    ));
                }
            }
        }
        if !data.waiting.is_empty() {
            body = body.child(pane::section(
                tt("extensions.connection.needsApproval"),
                theme,
            ));
            for skill in &data.waiting {
                if let Some(item) = &skill.external {
                    body = body.child(pane::caption(
                        item.name.clone(),
                        if item.changed_on_disk {
                            tt("extensions.skills.changedOnDisk")
                        } else {
                            tt("extensions.connection.needsApproval")
                        },
                        theme,
                    ));
                }
            }
        }
        body.into_any_element()
    }

    fn skill_detail(
        &self,
        command: &SlashCommand,
        request: GetSkillDetailRequest,
        allowed: bool,
        theme: Theme,
        cx: &Context<Self>,
    ) -> Div {
        if self.skill.loading() {
            return pane::loading(theme);
        }
        if let Some(error) = self.skill.error() {
            return pane::retry(
                error.to_owned(),
                theme,
                cx.listener(move |this, _, _, cx| this.load_skill(request.clone(), cx)),
            );
        }
        let mut view = column().flex_none().gap(px(6.)).p_2();
        let Some(info) = self.skill.data() else {
            return view;
        };
        view = view.child(slash::details(command, !self.ctx.session_id.is_empty()));
        let name = format!("/{}", command.name);
        if allowed && slash::eligible(command, !self.ctx.session_id.is_empty()) {
            view = view.child(
                button("use-skill", tt("composer.suggestion.insert"), theme).on_click(cx.listener(
                    move |this, _, window, cx| {
                        if this.ctx.session_id.is_empty() {
                            this.ctx.new_draft(&name, window, cx);
                        } else {
                            this.ctx.append_draft(&name, window, cx);
                        }
                    },
                )),
            );
        }
        view.child(harness_markdown::blocks(
            "extension-skill",
            &info.body,
            &theme,
        ))
        .when(info.truncated, |view| view.child("…"))
        .children(info.files.iter().cloned())
    }

    pub(super) fn plugins(
        &self,
        data: &ListExtensionPluginsResponse,
        theme: Theme,
        cx: &Context<Self>,
    ) -> AnyElement {
        if data.groups.is_empty() && data.marketplaces.is_empty() {
            return pane::empty("box", Tab::Plugins.empty(), "", theme).into_any_element();
        }
        let mut body = pane::body("extension-plugins", theme);
        for group in &data.groups {
            body = body.child(pane::section(group.title.clone(), theme));
            for row in &group.plugins {
                let Some(plugin) = row.plugin.as_ref() else {
                    continue;
                };
                let id = plugin.id.clone();
                let selected = self.selected.as_ref() == Some(&id);
                let name = if plugin.display_name.is_empty() {
                    &plugin.name
                } else {
                    &plugin.display_name
                };
                let status = if plugin.reason.is_empty() {
                    &plugin.description
                } else {
                    &plugin.reason
                };
                body = body.child(
                    Entry {
                        id: &id,
                        title: name,
                        description: status,
                        glyph: "box",
                        selected,
                    }
                    .render(theme, true, None, None)
                    .on_click(cx.listener(move |this, _, _, cx| {
                        if this.save.loading() {
                            return;
                        }
                        this.selected = (!selected).then(|| id.clone());
                        this.save.clear();
                        cx.notify();
                    })),
                );
                if selected {
                    body = body.child(self.plugin_detail(plugin, theme, cx));
                }
            }
        }
        if !data.marketplaces.is_empty() {
            body = body.child(pane::section(tt("extensions.plugins.marketplaces"), theme));
            for market in &data.marketplaces {
                body = body.child(pane::caption(
                    market.name.clone(),
                    market.source.clone(),
                    theme,
                ));
            }
        }
        body.into_any_element()
    }

    fn plugin_action(
        &self,
        plugin: &Plugin,
        label: &'static str,
        change: Change,
        theme: Theme,
        cx: &Context<Self>,
    ) -> Menu {
        let id = plugin.id.clone();
        let key = match change {
            Change::Toggle(_) => "plugin-toggle",
            Change::Approval(_) => "plugin-approval",
        };
        pane::select_menu(key, label, theme)
            .disabled(self.save.loading())
            .item(
                menu_item(label)
                    .description(format_tt(
                        "extensions.connectors.confirmUpdate",
                        &[&plugin.name],
                    ))
                    .on_click(cx.listener(move |this, _, _, cx| {
                        if this.selected.as_ref() != Some(&id) || this.save.loading() {
                            return;
                        }
                        let service = this.ctx.service.clone();
                        match &change {
                            Change::Toggle(request) => {
                                let request = request.clone();
                                this.mutate(
                                    async move { service.set_plugin_enabled(request).await },
                                    cx,
                                );
                            }
                            Change::Approval(request) => {
                                let request = request.clone();
                                this.mutate(
                                    async move { service.set_plugin_approval(request).await },
                                    cx,
                                );
                            }
                        }
                    })),
            )
    }

    fn plugin_detail(&self, plugin: &Plugin, theme: Theme, cx: &Context<Self>) -> Div {
        let mut detail = column()
            .flex_none()
            .gap(px(6.))
            .p_2()
            .child(plugin.description.clone())
            .child(plugin.version.clone());
        if let Some(contents) = &plugin.contents {
            detail = detail.children(contents_text(contents));
        }
        if matches!(
            plugin.status(),
            PluginStatus::NotInstalled | PluginStatus::BlockedByPolicy | PluginStatus::Unspecified
        ) {
            return detail;
        }
        let mut actions = row().flex_wrap().gap(px(6.));
        if !plugin.managed {
            let request = SetPluginEnabledRequest {
                id: plugin.id.clone(),
                enabled: !plugin.enabled,
            };
            let label = if plugin.enabled {
                tt("common.action.disable")
            } else {
                tt("common.action.enable")
            };
            actions = actions.child(self.plugin_action(
                plugin,
                label,
                Change::Toggle(request),
                theme,
                cx,
            ));
        }
        if let Some(request) = approval(plugin) {
            let label = if plugin.approved {
                tt("extensions.connectors.revokeTrust")
            } else {
                tt("extensions.plugins.approveDevice")
            };
            detail = detail.child(plugin.content_hash.clone());
            actions = actions.child(self.plugin_action(
                plugin,
                label,
                Change::Approval(request),
                theme,
                cx,
            ));
        }
        detail.child(actions)
    }
}

fn approval(plugin: &Plugin) -> Option<SetPluginApprovalRequest> {
    if !plugin.approved
        && (plugin.contents.is_none()
            || plugin.content_hash.is_empty()
            || matches!(
                plugin.status(),
                PluginStatus::Broken | PluginStatus::ChangedOnDisk
            ))
    {
        return None;
    }
    Some(SetPluginApprovalRequest {
        id: plugin.id.clone(),
        approved: !plugin.approved,
        content_hash: if plugin.approved {
            String::new()
        } else {
            plugin.content_hash.clone()
        },
    })
}

fn contents_text(contents: &PluginContents) -> Vec<String> {
    let mut sections = Vec::new();
    for (name, values) in [
        (tt("session.context.category.skills"), &contents.skills),
        (tt("extensions.tabs.commands"), &contents.commands),
        (tt("agents.title"), &contents.agents),
        (
            tt("extensions.plugins.outputStyles"),
            &contents.output_styles,
        ),
        (
            tt("extensions.plugins.permissions"),
            &contents.allowed_tools,
        ),
        (tt("extensions.plugins.panes"), &contents.ui_capabilities),
        ("UI", &contents.ui_network),
    ] {
        if !values.is_empty() {
            sections.push(format!("{name} · {}", values.join(", ")));
        }
    }
    sections.extend(
        contents
            .hooks
            .iter()
            .map(|hook| format!("{} · {} · {}", tt("hooks.title"), hook.event, hook.command)),
    );
    sections.extend(contents.mcp_servers.iter().map(|server| {
        format!(
            "{} · {} · {}",
            tt("extensions.tabs.connectors"),
            server.name,
            server.command
        )
    }));
    sections.extend(contents.panes.iter().map(|pane| {
        format!(
            "{} · {} · {}",
            tt("extensions.plugins.panes"),
            pane.title,
            pane.page
        )
    }));
    sections.extend(contents.status_items.iter().map(|item| {
        format!(
            "{} · {} · {}",
            tt("extensions.plugins.statusBar"),
            item.text,
            item.prompt
        )
    }));
    sections
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn approval_requires_reviewable_content_and_binds_the_hash_shown() {
        let mut plugin = Plugin {
            id: "test@catalog".into(),
            status: PluginStatus::NeedsApproval as i32,
            ..Default::default()
        };
        assert!(approval(&plugin).is_none());
        plugin.content_hash = "shown".into();
        assert!(approval(&plugin).is_none());
        plugin.contents = Some(PluginContents::default());
        assert_eq!(approval(&plugin).unwrap().content_hash, "shown");
        plugin.status = PluginStatus::ChangedOnDisk as i32;
        assert!(approval(&plugin).is_none());
        plugin.approved = true;
        let request = approval(&plugin).unwrap();
        assert!(!request.approved);
        assert!(request.content_hash.is_empty());
    }
}
