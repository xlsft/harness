use super::{
    matches,
    search::{plugin_matches, skill_matches},
};
use gpui::{AnyElement, Context, Div, SharedString, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{Theme, button, column, icon, list_action, pane, row, tooltip};
use harness_wire::harness::agent::v1::{
    AddPluginMarketplaceRequest, ExtensionSkill, GetSkillDetailRequest,
    ListExtensionPluginsResponse, ListExtensionSkillsResponse, Plugin, PluginContents,
    SlashCommand,
};
use harness_workspace::slash;

use super::{
    Extensions, Tab,
    catalog::audits,
    management::{marketplace_actions, plugin_actions, skill_actions},
    operation::Change,
};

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
        interactive: bool,
        hint: Option<String>,
        status: Option<Div>,
    ) -> gpui::Stateful<Div> {
        let theme = Theme::current();

        pane::item(SharedString::from(self.id.to_owned()))
            .h(px(44.))
            .tooltip(tooltip(hint.unwrap_or_else(|| {
                format!("{}\n{}", self.title, self.description)
            })))
            .when(self.selected, |view| view.bg(theme.raised))
            .child(icon(self.glyph, 14., theme.muted))
            .child(pane::caption(
                self.title.to_owned(),
                self.description.to_owned(),
            ))
            .children(status)
            .when(interactive, |view| {
                list_action(view).child(icon(
                    if self.selected { "down" } else { "right" },
                    12.,
                    theme.muted,
                ))
            })
    }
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
        query: &str,
        cx: &Context<Self>,
    ) -> AnyElement {
        let theme = Theme::current();

        let mut body = pane::body("extension-skills");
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
        let mut any_skill = false;
        for group in &data.groups {
            let mut rows = group
                .skills
                .iter()
                .filter(|s| skill_matches(query, s, &group.title))
                .peekable();
            if rows.peek().is_none() {
                continue;
            }
            any_skill = true;
            body = body.child(pane::section(group.title.clone()));
            for skill in rows {
                body = body.child(self.skill_row(skill, &group.key, cx));
            }
        }
        let mut waiting = data
            .waiting
            .iter()
            .filter(|s| skill_matches(query, s, ""))
            .peekable();
        if waiting.peek().is_some() {
            any_skill = true;
            body = body.child(pane::section(tt("extensions.connection.needsApproval")));
            for skill in waiting {
                body = body.child(self.skill_row(skill, "waiting", cx));
            }
        }
        body.when(!any_skill, |view| {
            view.child(super::Search::empty(query, Tab::Skills.empty()))
        })
        .into_any_element()
    }

    fn skill_row(&self, skill: &ExtensionSkill, group: &str, cx: &Context<Self>) -> Div {
        let mut view = column().flex_none();
        let external = skill.external.as_ref();
        let command = skill.command.as_ref();
        let Some(name) = command
            .map(|c| &c.name)
            .or_else(|| external.map(|v| &v.name))
        else {
            return view;
        };
        let path = command.map_or("", |c| c.path.as_str());
        let key = format!("skill-{group}-{name}-{path}");
        let selected = self.selected.as_ref() == Some(&key);
        let description = if skill.blocked_by_policy {
            tt("extensions.skills.blockedByAdmin")
        } else if external.is_some_and(|v| v.changed_on_disk) {
            tt("extensions.skills.changedOnDisk")
        } else if external.is_some_and(|v| !v.approved) {
            tt("extensions.connection.needsApproval")
        } else if command.is_some_and(|c| !c.enabled) {
            tt("common.status.off")
        } else {
            command.map_or("", |c| &c.description)
        };
        let request = command.map(|c| GetSkillDetailRequest {
            name: c.name.clone(),
            path: c.path.clone(),
            cwd: self.folder.clone(),
        });
        let trigger = Entry {
            id: &key,
            title: name,
            description,
            glyph: "page",
            selected,
        }
        .render(!self.save.loading(), None, None);
        let read = request.clone();
        view = view.child(trigger.on_click(cx.listener(move |this, _, _, cx| {
            if this.save.loading() {
                return;
            }
            this.skill.clear();
            this.save.clear();
            this.selected = (!selected).then(|| key.clone());
            if !selected && let Some(request) = &read {
                this.load_skill(request.clone(), cx);
            }
            cx.notify();
        })));
        if !selected {
            return view;
        }
        if let Some(item) = external {
            view = view
                .child(pane::caption(item.source.clone(), item.description.clone()))
                .child(item.content_hash.clone())
                .children(audits(&item.audits))
                .children(item.files.iter().cloned());
        }
        if let (Some(command), Some(request)) = (command, request) {
            view = view.child(self.skill_detail(command, request, !skill.blocked_by_policy, cx));
        }
        let actions = skill_actions(skill, &self.folder);
        if !actions.is_empty() {
            view = view.child(self.operations(name, actions, cx));
        }
        view
    }

    fn skill_detail(
        &self,
        command: &SlashCommand,
        request: GetSkillDetailRequest,
        allowed: bool,
        cx: &Context<Self>,
    ) -> Div {
        if self.skill.loading() {
            return pane::loading();
        }
        if let Some(error) = self.skill.error() {
            return pane::retry(
                error.to_owned(),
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
                button("use-skill", tt("composer.suggestion.insert")).on_click(cx.listener(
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
        view.child(harness_markdown::blocks("extension-skill", &info.body))
            .when(info.truncated, |view| view.child("…"))
            .children(info.files.iter().cloned())
    }

    pub(super) fn plugins(
        &self,
        data: &ListExtensionPluginsResponse,
        query: &str,
        cx: &Context<Self>,
    ) -> AnyElement {
        let mut any_plugin = false;
        let mut body = pane::body("extension-plugins");
        for group in &data.groups {
            let mut rows = group
                .plugins
                .iter()
                .filter(|row| plugin_matches(query, row, &group.title))
                .peekable();
            if rows.peek().is_none() {
                continue;
            }
            any_plugin = true;
            body = body.child(pane::section(group.title.clone()));
            for row in rows {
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
                    .render(true, None, None)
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
                    body = body.child(self.plugin_detail(plugin, cx));
                }
            }
        }
        let mut markets = data
            .marketplaces
            .iter()
            .filter(|m| matches(query, &[&m.name, &m.source, &m.description]))
            .peekable();
        let mut suggestions = data
            .suggested_marketplaces
            .iter()
            .filter(|(name, source)| matches(query, &[name, source]))
            .collect::<Vec<_>>();
        if markets.peek().is_some() || !suggestions.is_empty() {
            any_plugin = true;
            body = body.child(pane::section(tt("extensions.plugins.marketplaces")));
            for market in markets {
                let actions = marketplace_actions(market);
                body = body.child(
                    row()
                        .gap(px(6.))
                        .child(pane::caption(market.name.clone(), market.source.clone()))
                        .when(!actions.is_empty(), |row| {
                            row.child(self.operations(&market.name, actions, cx))
                        }),
                );
                for text in [&market.refusal, &market.problem] {
                    if !text.is_empty() {
                        body = body.child(text.clone());
                    }
                }
            }

            suggestions.sort_by_key(|(name, _)| *name);
            for (name, source) in suggestions {
                let action = Change::AddMarketplace(AddPluginMarketplaceRequest {
                    source: source.clone(),
                });
                body = body.child(
                    row()
                        .gap(px(6.))
                        .child(pane::caption(name.clone(), source.clone()))
                        .child(self.operations(name, vec![action], cx)),
                );
            }
        }
        body.when(!any_plugin, |view| {
            view.child(super::Search::empty(query, Tab::Plugins.empty()))
        })
        .into_any_element()
    }

    fn plugin_detail(&self, plugin: &Plugin, cx: &Context<Self>) -> Div {
        let mut detail = column()
            .flex_none()
            .gap(px(6.))
            .p_2()
            .child(plugin.description.clone())
            .child(plugin.version.clone());
        if let Some(contents) = &plugin.contents {
            detail = detail.children(contents_text(contents));
        }
        detail = detail
            .child(plugin.content_hash.clone())
            .children(plugin.problems.iter().cloned());
        let actions = plugin_actions(plugin, &self.folder);
        if actions.is_empty() {
            return detail;
        }
        detail.child(self.operations(&plugin.name, actions, cx))
    }
}

pub(super) fn contents_text(contents: &PluginContents) -> Vec<String> {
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
