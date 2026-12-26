//! Window-local model search and device-local favorites.
use gpui::{Context, Entity, SharedString, Subscription, Window, div, prelude::*};
use harness_input::{Changed, TextInput};
use harness_locales::{format_tt, tt};
use harness_ui::{Menu, MenuItem, Theme, icon_button, menu_item};
use harness_wire::harness::{agent::v1::SetModelRequest, llm::v1::Effort};

use super::{Command, Shell, Target, catalog, fallback, on_choice, picker};

pub(crate) struct Models {
    pinned: Vec<String>,
    query: Entity<TextInput>,
    _changes: Subscription,
}

impl Models {
    pub(crate) fn new(window: &mut Window, cx: &mut Context<Shell>) -> Self {
        let query =
            cx.new(|cx| TextInput::single_line(tt("Search models"), window, cx).menu_search());
        let changes = cx.subscribe(&query, |_, _, _: &Changed, cx| cx.notify());
        Self {
            pinned: Vec::new(),
            query,
            _changes: changes,
        }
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

struct Sections<'a> {
    pinned: &'a [String],
    query: String,
    theme: Theme,
    favorites: Vec<MenuItem>,
    groups: Vec<(&'a str, Vec<MenuItem>)>,
}

impl<'a> Sections<'a> {
    fn add(
        &mut self,
        group: &'a str,
        engine: &str,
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
            format_tt("Remove {0} from favorites", &[&label])
        } else {
            format_tt("Add {0} to favorites", &[&label])
        };
        let selector = format!("pin-{key}");
        let star = icon_button(
            SharedString::from(format!("star-{key}")),
            if pinned { "star-filled" } else { "star" },
            hint,
            self.theme,
        )
        .size(14.)
        .hit_size(24.)
        .on_click(cx.listener(move |this, _, _, cx| {
            cx.stop_propagation();
            this.controls.toggle(&key);
            cx.notify();
        }));
        let item = item.trailing(div().debug_selector(move || selector).child(star));
        if pinned {
            self.favorites.push(item);
            return;
        }
        if let Some((_, items)) = self.groups.iter_mut().find(|(title, _)| *title == group) {
            items.push(item);
        } else {
            self.groups.push((group, vec![item]));
        }
    }

    fn finish(self) -> Vec<MenuItem> {
        let mut choices = Vec::new();
        for (title, items) in std::iter::once((tt("Favorites"), self.favorites)).chain(self.groups)
        {
            for (index, item) in items.into_iter().enumerate() {
                choices.push(if index == 0 {
                    item.section(title.to_owned())
                } else {
                    item
                });
            }
        }
        if choices.is_empty() {
            choices.push(menu_item(tt("No models match.")).disabled(true));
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
                this.drafts.options.model = model;
                this.drafts.options.effort = Effort::Unspecified as i32;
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
                    fallback(&agent.agent_name, tt("Agent")),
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
            let current = target.model(Some(profile));
            if profile.models.is_empty() {
                for id in profile
                    .model_ids
                    .iter()
                    .filter(|id| !remote || !id.starts_with("local:"))
                {
                    sections.add(
                        tt("Models"),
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
                        fallback(&model.provider, tt("Models")),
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
        picker(
            "composer-model",
            label,
            tt("Model"),
            sections.finish(),
            self.busy(),
            theme,
        )
        .search(self.controls.query.clone())
        .on_open(cx.listener(|this, _, window, cx| {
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
