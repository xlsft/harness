//! Window-local model search and device-local favorites.
use crate::resource::Resource;
use gpui::{Context, Entity, Focusable, SharedString, Subscription, Window, div, prelude::*};
use harness_input::{Changed, Placeholder, TextInput};
use harness_locales::{format_tt, tt};
use harness_ui::{Menu, MenuItem, Theme, button, icon_button, menu_item};
use harness_wire::harness::agent::v1::{AcpModelsStatus, ListAcpAgentsResponse, SetModelRequest};

use super::{Command, Shell, Target, catalog, fallback, on_choice, picker};

#[derive(Clone, Copy, PartialEq)]
pub(super) enum Picker {
    Model,
    Effort,
}

pub(crate) struct Models {
    pub(super) requested: std::cell::Cell<Option<Picker>>,
    pub(super) agents: Resource<ListAcpAgentsResponse>,
    pub(super) poll: Option<gpui::Task<()>>,
    pub(super) watching: bool,
    _blur: Subscription,
    pinned: Vec<String>,
    query: Entity<TextInput>,
    _changes: Subscription,
}

impl Models {
    pub(crate) fn new(window: &mut Window, cx: &mut Context<Shell>) -> Self {
        let query = cx.new(|cx| {
            TextInput::single_line(
                Placeholder::Localized(|| tt("composer.model.search")),
                window,
                cx,
            )
            .menu_search()
        });
        let changes = cx.subscribe(&query, |_, _, _: &Changed, cx| cx.notify());
        let blur = cx.on_blur(&query.focus_handle(cx), window, |this, _, _| {
            this.controls.stop_watching();
        });
        Self {
            requested: Default::default(),
            poll: None,
            watching: false,
            _blur: blur,
            agents: Resource::default(),
            pinned: Vec::new(),
            query,
            _changes: changes,
        }
    }

    fn stop_watching(&mut self) {
        if self.watching {
            self.watching = false;
            self.poll = None;
            self.agents.cancel();
        }
    }

    pub(crate) fn disconnect(&mut self, window: &mut Window, cx: &mut Context<Shell>) {
        self.stop_watching();
        self.requested.take();
        self.agents.clear();
        self.query
            .update(cx, |query, cx| query.set_value("", window, cx));
    }

    fn toggle(&mut self, key: &str) {
        if self.pinned.iter().any(|id| id == key) {
            self.pinned.retain(|id| id != key);
        } else {
            self.pinned.push(key.to_owned());
        }
    }
}

fn key(engine: &str, id: &str) -> String {
    if engine.is_empty() || engine == "harness" {
        id.to_owned()
    } else {
        format!("{engine}/{id}")
    }
}

struct Group<'a> {
    name: &'a str,
    engine: &'a str,
    items: Vec<MenuItem>,
}

struct Sections<'a> {
    pinned: &'a [String],
    query: String,
    theme: Theme,
    favorites: Vec<MenuItem>,
    groups: Vec<Group<'a>>,
}

impl<'a> Sections<'a> {
    fn add(
        &mut self,
        group: &'a str,
        engine: &'a str,
        id: &str,
        name: &str,
        item: MenuItem,
        cx: &Context<Shell>,
    ) {
        if !self.query.is_empty()
            && ![id, name, group]
                .iter()
                .any(|field| field.to_lowercase().contains(&self.query))
        {
            return;
        }
        let key = key(engine, id);
        let pinned = self.pinned.contains(&key);
        let label = fallback(name, id);
        let hint = if pinned {
            format_tt("composer.model.removeFavorite", &[&label])
        } else {
            format_tt("composer.model.addFavorite", &[&label])
        };
        let selector = format!("pin-{key}");
        let star = icon_button(
            SharedString::from(format!("star-{key}")),
            if pinned { "star-filled" } else { "star" },
            hint,
            self.theme,
        )
        .size(14.)
        .color(if pinned {
            self.theme.warn
        } else {
            self.theme.muted
        })
        .hit_size(24.)
        .on_click(cx.listener(move |this, _, _, cx| {
            cx.stop_propagation();
            this.controls.toggle(&key);
            cx.notify();
        }));
        let star = if pinned {
            star
        } else {
            star.reveal_on_hover("menu-item")
        };
        let item = item.trailing(div().debug_selector(move || selector).child(star));
        if pinned {
            self.favorites.push(item);
            return;
        }
        self.push(group, engine, item);
    }

    fn push(&mut self, name: &'a str, engine: &'a str, item: MenuItem) {
        if let Some(group) = self
            .groups
            .iter_mut()
            .find(|group| group.name == name && group.engine == engine)
        {
            group.items.push(item);
        } else {
            self.groups.push(Group {
                name,
                engine,
                items: vec![item],
            });
        }
    }

    fn retry(&mut self, name: &'a str, engine: &'a str, error: &str, cx: &Context<Shell>) {
        let selector = format!("retry-{engine}");
        let retry = button("retry", tt("common.action.tryAgain"), self.theme)
            .hit_size(22.)
            .on_click(cx.listener(|this, _, window, cx| {
                this.controls.query.focus_handle(cx).focus(window);
                this.controls.watching = true;
                this.refresh_agents(true, cx);
            }));
        let item = menu_item(fallback(error, tt("providers.acp.failed")).to_owned())
            .trailing(div().debug_selector(move || selector).child(retry));
        self.push(name, engine, item);
    }

    fn finish(self) -> Vec<MenuItem> {
        let mut choices = Vec::new();
        let favorites = Group {
            name: tt("composer.model.favorites"),
            engine: "",
            items: self.favorites,
        };
        for group in std::iter::once(favorites).chain(self.groups) {
            for (index, item) in group.items.into_iter().enumerate() {
                choices.push(if index == 0 {
                    item.section(group.name.to_owned())
                } else {
                    item
                });
            }
        }
        if choices.is_empty() {
            choices.push(menu_item(tt("composer.model.noMatches")).disabled(true));
        }
        choices
    }
}

impl Shell {
    /// Restore engine-qualified model IDs from the native preference store.
    pub fn set_pinned_models(&mut self, keys: Vec<String>) {
        self.controls.pinned = keys;
    }

    /// Read the model keys to persist with this window's preferences.
    pub fn pinned_models(&self) -> &[String] {
        &self.controls.pinned
    }

    fn add_agents<'a>(
        &'a self,
        target: Target<'_>,
        sections: &mut Sections<'a>,
        cx: &Context<Self>,
    ) {
        let agents = &self.controls.agents;
        if let Some(response) = agents.data() {
            for agent in response.agents.iter().filter(|agent| agent.selectable) {
                let engine = &agent.engine;
                for model in &agent.models {
                    let selected = matches!(target, Target::Draft(draft, _) if draft.engine == *engine && draft.model == model.id);
                    let owner = engine.clone();
                    let item = catalog::option(
                        fallback(&model.name, &model.id),
                        &model.description,
                        model.id.clone(),
                        selected,
                        cx,
                        on_choice(target, move |this, model, cx| {
                            this.controls.stop_watching();
                            if this.selected.is_none() {
                                super::acp::choose_model(
                                    &mut this.drafts.options,
                                    owner.clone(),
                                    model,
                                );
                                this.refresh_slash(cx);
                            }
                        }),
                    );
                    let item = if target.session().is_some() {
                        item.disabled(true)
                            .description(response.session_switch_refusal.clone())
                    } else {
                        item
                    };
                    sections.add(&agent.name, engine, &model.id, &model.name, item, cx);
                }
                if agent.models_status() == AcpModelsStatus::Failed && sections.query.is_empty() {
                    sections.retry(&agent.name, engine, &agent.models_error, cx);
                } else if agent.models.is_empty()
                    && agent.models_status() == AcpModelsStatus::Probing
                    && sections.query.is_empty()
                {
                    sections.push(
                        &agent.name,
                        engine,
                        menu_item(tt("models.search.loading")).disabled(true),
                    );
                }
            }
        }
        if let Some(error) = agents.error() {
            sections.retry(tt("agents.title"), "", error, cx);
        } else if agents.loading() && agents.data().is_none() && sections.query.is_empty() {
            sections.push(
                tt("agents.title"),
                "",
                menu_item(tt("models.search.loading")).disabled(true),
            );
        }
    }

    pub(super) fn model_picker(
        &self,
        target: Target<'_>,
        label: &str,
        theme: Theme,
        cx: &Context<Self>,
    ) -> Menu {
        let mut sections = Sections {
            pinned: self.pinned_models(),
            query: self.controls.query.read(cx).value().trim().to_lowercase(),
            theme,
            favorites: Vec::new(),
            groups: Vec::new(),
        };
        let engine = target.session().map(|info| info.engine.clone());
        let select = on_choice(target, move |this, model: String, cx| {
            this.controls.stop_watching();
            if let Some(session_id) = &this.selected {
                this.resolve(
                    Command::SetModel(SetModelRequest {
                        session_id: session_id.clone(),
                        model,
                        engine: engine.clone().unwrap_or_default(),
                    }),
                    cx,
                );
            } else {
                super::acp::choose_model(&mut this.drafts.options, String::new(), model);
                this.refresh_slash(cx);
            }
        });
        let remote = target.session().is_some_and(|info| info.remote);
        if let Some(info) = target.session()
            && let Some(agent) = &info.acp
        {
            for model in &agent.models {
                let item = catalog::option(
                    fallback(&model.name, &model.id),
                    &model.description,
                    model.id.clone(),
                    model.id == agent.current_model_id,
                    cx,
                    select.clone(),
                );
                sections.add(
                    fallback(&agent.agent_name, tt("common.label.agent")),
                    &info.engine,
                    &model.id,
                    &model.name,
                    item,
                    cx,
                );
            }
        } else if let Some(profile) = self
            .profile
            .as_deref()
            .filter(|_| target.supports(super::SessionFeature::ModelCatalog))
        {
            let current = if matches!(target, Target::Draft(draft, _) if draft.engine.starts_with("acp:"))
            {
                ""
            } else {
                target.model(Some(profile))
            };
            if profile.models.is_empty() {
                for id in profile
                    .model_ids
                    .iter()
                    .filter(|id| !remote || !id.starts_with("local:"))
                {
                    sections.add(
                        tt("models.catalog.title"),
                        "",
                        id,
                        id,
                        catalog::option(id, "", id.clone(), current == id, cx, select.clone()),
                        cx,
                    );
                }
            } else {
                for model in profile.models.iter().filter(|m| !remote || !m.local) {
                    let group = fallback(
                        &model.provider_name,
                        fallback(&model.provider, tt("models.catalog.title")),
                    );
                    sections.add(
                        group,
                        "",
                        &model.id,
                        &model.display_name,
                        catalog::model_item(model, current, cx, select.clone()),
                        cx,
                    );
                }
            }
        }
        let include_agents = !remote && target.session().is_none_or(|s| s.acp.is_none());
        if include_agents {
            self.add_agents(target, &mut sections, cx);
        }
        picker(
            "composer-model",
            label,
            tt("composer.model.label"),
            sections.finish(),
            self.busy(),
            theme,
        )
        .search(self.controls.query.clone())
        .on_open(cx.listener(move |this, _, window, cx| {
            if include_agents {
                this.controls.watching = true;
                this.refresh_agents(false, cx);
            }
            this.controls
                .query
                .update(cx, |query, cx| query.set_value("", window, cx));
            cx.notify();
        }))
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn favorites_keep_agent_models_separate_from_server_models() {
        assert_eq!(super::key("harness", "test"), "test");
        assert_eq!(super::key("", "test"), "test");
        assert_ne!(super::key("acp:a", "test"), super::key("acp:b", "test"));
        assert_ne!(super::key("acp:a", "test"), super::key("", "test"));
    }
}
