//! Native settings navigation. Remote preferences and device choices have different lifetimes.

mod appearance;
mod limits;
mod preferences;
mod sandbox;

use gpui::{
    AnyElement, AnyView, App, Context, Entity, SharedString, Subscription, Window, canvas, div,
    prelude::*, px,
};
use harness_input::{Changed, Placeholder, TextInput};
use harness_locales::tt;
use harness_ui::{Theme, icon, list_action, menu_item, pane, tooltip};
use harness_wire::harness::agent::v1::{DeviceSettings, GetSandboxStatusResponse, UserPreferences};

use super::{Pane, PaneContext, resource::Resource};

const SETTINGS_WIDE: f32 = 768.;

struct Section {
    key: &'static str,
    label: &'static str,
    glyph: &'static str,
    keywords: &'static str,
}

impl Section {
    fn matches(&self, query: &str) -> bool {
        let query = query.trim().to_lowercase();
        self.label.to_lowercase().contains(&query)
            || self.key.contains(&query)
            || self.keywords.contains(&query)
    }
}

fn sections() -> Vec<Section> {
    let speech = Pane::settings("speech");
    [
        Section {
            key: "appearance",
            label: tt("settings.appearance.title"),
            glyph: "palette",
            keywords: tt("settings.search.appearance"),
        },
        Section {
            key: "account",
            label: tt("settings.account.title"),
            glyph: "lock",
            keywords: tt("settings.search.account"),
        },
        Section {
            key: "models",
            label: tt("models.catalog.title"),
            glyph: "ai",
            keywords: tt("settings.search.models"),
        },
        Section {
            key: "sessions",
            label: tt("settings.sessions.title"),
            glyph: "session",
            keywords: tt("settings.search.sessions"),
        },
        Section {
            key: "memory",
            label: tt("settings.memory.title"),
            glyph: "doc",
            keywords: tt("settings.search.memory"),
        },
        Section {
            key: "speech",
            label: speech.title(),
            glyph: speech.icon(),
            keywords: tt("settings.search.speech"),
        },
        Section {
            key: "sandbox",
            label: tt("diagnostics.check.sandbox"),
            glyph: "box",
            keywords: tt("settings.search.sandbox"),
        },
        Section {
            key: "hooks",
            label: tt("hooks.title"),
            glyph: "hook",
            keywords: tt("settings.search.hooks"),
        },
        Section {
            key: "about",
            label: tt("settings.about.title"),
            glyph: "info",
            keywords: tt("settings.search.about"),
        },
    ]
    .into_iter()
    .filter(|item| item.key != "speech" || speech != Pane::Settings)
    .collect()
}

struct Settings {
    ctx: PaneContext,
    section: String,
    search: Entity<TextInput>,
    _changed: Subscription,
    _device_changed: Subscription,
    language_save: Resource<()>,
    wide: bool,
    device: Resource<DeviceSettings>,
    preferences: Resource<UserPreferences>,
    edit: Option<limits::Edit>,
    sandbox: Resource<GetSandboxStatusResponse>,
    sandbox_form: Option<sandbox::Form>,
}

pub(super) fn open(ctx: PaneContext, window: &mut Window, cx: &mut App) -> AnyView {
    cx.new(|cx| {
        let search = cx.new(|cx| {
            TextInput::single_line(
                Placeholder::Localized(|| tt("common.action.search")),
                window,
                cx,
            )
        });
        let mut settings = Settings {
            section: ctx.section.clone().unwrap_or_else(|| "appearance".into()),
            ctx,
            _changed: cx.subscribe(&search, |_, _, _: &Changed, cx| cx.notify()),
            _device_changed: cx.observe_global::<crate::preferences::Device>(|_, cx| cx.notify()),
            language_save: Resource::default(),
            search,
            wide: false,
            device: Resource::default(),
            preferences: Resource::default(),
            edit: None,
            sandbox: Resource::default(),
            sandbox_form: None,
        };
        settings.load(cx);
        settings
    })
    .into()
}

impl Settings {
    fn load(&mut self, cx: &mut Context<Self>) {
        match self.section.as_str() {
            "appearance" => self.load_device(None, cx),
            "sessions" => {
                self.load_device(None, cx);
                self.load_preferences(None, cx);
            }
            "memory" => self.load_preferences(None, cx),
            "sandbox" => self.load_sandbox(cx),
            _ => {}
        }
    }

    fn select(&mut self, key: &'static str, window: &mut Window, cx: &mut Context<Self>) {
        if self.section == key {
            return;
        }
        match Pane::settings(key) {
            Pane::Settings => {
                self.edit = None;
                self.sandbox_form = None;
                self.section = key.into();
                self.load(cx);
                cx.notify();
            }
            pane => self.ctx.open_pane(pane, window, cx),
        }
    }

    fn navigation(&self, theme: Theme, cx: &mut Context<Self>) -> AnyElement {
        if !self.wide {
            let choices = sections();
            let label = choices
                .iter()
                .find(|item| item.key == self.section)
                .map_or(tt("pane.settings.title"), |item| item.label);
            return pane::toolbar(theme)
                .child(pane::select_menu("settings-sections", label, theme).items(
                    choices.into_iter().map(|item| {
                        let enabled = self.ctx.can_open(Pane::settings(item.key), cx);
                        let entry = menu_item(item.label);
                        let entry = if enabled {
                            entry
                        } else {
                            entry
                                .disabled(true)
                                .description(tt("settings.sessions.openRequired"))
                        };
                        entry
                            .icon(item.glyph)
                            .selected(self.section == item.key)
                            .on_click(cx.listener(move |this, _, window, cx| {
                                this.select(item.key, window, cx)
                            }))
                    }),
                ))
                .into_any_element();
        }
        let query = self.search.read(cx).value();
        let mut list = pane::body("settings-sections", theme)
            .flex_none()
            .w(px(200.))
            .h_full()
            .gap(px(2.))
            .border_r_1()
            .border_color(theme.line)
            .child(div().mb(px(8.)).child(self.search.clone()));
        let mut found = false;
        for item in sections().into_iter().filter(|item| item.matches(query)) {
            found = true;
            let current = item.key == self.section;
            let enabled = self.ctx.can_open(Pane::settings(item.key), cx);
            list = list.child(
                pane::item(item.key, theme)
                    .when(current, |view| {
                        view.bg(theme.raised).text_color(theme.strong)
                    })
                    .tooltip(tooltip(if enabled {
                        item.label
                    } else {
                        tt("settings.sessions.openRequired")
                    }))
                    .child(icon(item.glyph, 14., theme.text))
                    .child(div().min_w_0().truncate().child(item.label))
                    .when_else(
                        enabled,
                        |view| {
                            list_action(view, theme).on_click(cx.listener(
                                move |this, _, window, cx| this.select(item.key, window, cx),
                            ))
                        },
                        |view| view.text_color(theme.disabled),
                    ),
            );
        }
        list.when(!found, |list| list.child(tt("common.filter.empty")))
            .into_any_element()
    }

    fn content(&mut self, theme: Theme, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let body = pane::body(SharedString::from(self.section.clone()), theme)
            .px(px(if self.wide { 28. } else { 16. }))
            .pt(px(20.))
            .pb(px(32.));
        match self.section.as_str() {
            "appearance" => body.child(self.device_options(theme, cx)),
            "account" => body.child(self.language(theme, cx)),
            "sandbox" => body.child(self.sandbox_options(theme, window, cx)),
            "sessions" | "memory" => body
                .when(self.section == "sessions", |body| {
                    body.child(self.device_options(theme, cx))
                })
                .child(self.preference_options(theme, cx)),
            _ => body.child(pane::empty(
                "settings",
                tt("common.status.unsupportedBuild"),
                tt("settings.section.unavailable"),
                theme,
            )),
        }
        .into_any_element()
    }
}

impl Render for Settings {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::from_appearance(window.appearance());
        let owner = cx.weak_entity();
        let wide = self.wide;
        pane::frame(theme)
            .relative()
            .when(wide, |view| view.flex_row())
            .child(
                canvas(
                    |_, _, _| (),
                    move |bounds, _, _, cx| {
                        let next = bounds.size.width >= px(SETTINGS_WIDE);
                        if next != wide {
                            cx.defer(move |cx| {
                                let _ = owner.update(cx, |this, cx| {
                                    this.wide = next;
                                    cx.notify();
                                });
                            });
                        }
                    },
                )
                .absolute()
                .inset_0(),
            )
            .child(self.navigation(theme, cx))
            .child(self.content(theme, window, cx))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn search_matches_localized_terms_without_changing_the_global_language() {
        let mut entry = sections().remove(0);
        entry.keywords = "тема светлая тёмная";
        assert!(entry.matches("  ТЁМНАЯ "));
        entry.keywords = "主题 浅色 深色";
        assert!(entry.matches("深色"));
    }

    #[test]
    fn navigation_search_uses_keywords_and_translated_labels() {
        let entries = sections();
        assert!(entries[0].matches("  DARK "));
        assert!(entries[1].matches("Locale"));
        assert!(entries[2].matches(tt("models.catalog.title")));
        assert!(!entries[0].matches("hooks"));
        assert_eq!(
            entries.iter().any(|item| item.key == "speech"),
            Pane::settings("speech") != Pane::Settings
        );
        for item in entries {
            assert!(item.matches(""));
        }
    }
}
