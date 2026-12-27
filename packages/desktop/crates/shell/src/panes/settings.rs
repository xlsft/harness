//! Native settings navigation. Remote preferences and device choices have different lifetimes.

mod account;
mod activity;
mod appearance;
mod classifiers;
mod computer;
mod images;
mod import;
mod limits;
mod memory;
mod preferences;
mod sandbox;
mod search;
mod styles;
mod usage;

use gpui::{
    AnyElement, AnyView, App, Context, Entity, SharedString, Subscription, Window, div, prelude::*,
    px,
};
use harness_input::{Placeholder, TextInput};
use harness_locales::tt;
use harness_ui::{Button, Theme, button, column, icon, list_action, menu_item, pane};
use harness_wire::harness::agent::v1::{GetSandboxStatusResponse, UserPreferences};

use super::{PaneContext, resource::Resource, search::Search};

const SETTINGS_WIDE: f32 = 768.;
const SETTINGS_SMALL: f32 = 640.;
const DEFAULT_SECTION: &str = "appearance";
const PANE_PADDING: f32 = 12.;

#[derive(Clone, Copy, PartialEq, Eq)]
enum Group {
    General,
    Agent,
    Integrations,
    Advanced,
    Product,
}

type Open = fn(PaneContext, &mut Window, &mut App) -> AnyView;

struct Section {
    open: Option<Open>,
    group: Group,
    key: &'static str,
    label: &'static str,
    glyph: &'static str,
    keywords: &'static str,
}

impl Section {
    fn with_view(mut self, open: Open) -> Self {
        self.open = Some(open);
        self
    }

    fn matches(&self, query: &str) -> bool {
        let query = query.trim().to_lowercase();
        self.label.to_lowercase().contains(&query)
            || self.key.contains(&query)
            || self.keywords.to_lowercase().contains(&query)
    }
}

fn sections() -> Vec<Section> {
    use Group::*;
    let section = |group, key, label, glyph, keywords| Section {
        group,
        key,
        label,
        glyph,
        keywords,
        open: None,
    };
    vec![
        section(
            General,
            "appearance",
            tt("settings.appearance.title"),
            "palette",
            tt("settings.search.appearance"),
        ),
        section(
            General,
            "account",
            tt("settings.account.title"),
            "lock",
            tt("settings.search.account"),
        )
        .with_view(account::open),
        section(
            General,
            "usage",
            tt("settings.usage.title"),
            "chart",
            tt("settings.search.usage"),
        )
        .with_view(usage::open),
        section(
            Agent,
            "models",
            tt("models.catalog.title"),
            "ai",
            tt("settings.search.models"),
        )
        .with_view(super::providers::open),
        section(
            Agent,
            "sessions",
            tt("settings.sessions.title"),
            "session",
            tt("settings.search.sessions"),
        ),
        section(
            Agent,
            "classifiers",
            tt("settings.classifiers.title"),
            "filter",
            tt("settings.search.classifiers"),
        )
        .with_view(classifiers::open),
        section(
            Agent,
            "styles",
            tt("settings.styles.title"),
            "brush",
            tt("settings.search.styles"),
        )
        .with_view(styles::open),
        section(
            Agent,
            "memory",
            tt("settings.memory.title"),
            "doc",
            tt("settings.search.memory"),
        ),
        section(
            Agent,
            "search",
            tt("settings.search.title"),
            "search",
            tt("settings.search.search"),
        )
        .with_view(search::open),
        section(
            Agent,
            "images",
            tt("settings.images.title"),
            "image",
            tt("settings.search.images"),
        )
        .with_view(images::open),
        section(
            Agent,
            "speech",
            tt("speech.dictation.title"),
            "mic",
            tt("settings.search.speech"),
        )
        .with_view(super::speech::open),
        section(
            Agent,
            "tts",
            tt("speech.readAloud.title"),
            "speaker",
            tt("settings.search.tts"),
        )
        .with_view(super::speech::open),
        section(
            Agent,
            "computer",
            tt("settings.computer.title"),
            "monitor",
            tt("settings.search.computer"),
        )
        .with_view(computer::open),
        section(
            Integrations,
            "trackers",
            tt("settings.trackers.title"),
            "tasks",
            tt("settings.search.trackers"),
        )
        .with_view(super::issues::open),
        section(
            Integrations,
            "cloud",
            tt("remote.cloud"),
            "box",
            tt("settings.search.cloud"),
        )
        .with_view(super::remote::open),
        section(
            Integrations,
            "ssh",
            tt("remote.hosts"),
            "terminal",
            tt("settings.search.ssh"),
        )
        .with_view(super::remote::open),
        section(
            Advanced,
            "sandbox",
            tt("diagnostics.check.sandbox"),
            "box",
            tt("settings.search.sandbox"),
        ),
        section(
            Advanced,
            "hooks",
            tt("hooks.title"),
            "hook",
            tt("settings.search.hooks"),
        )
        .with_view(super::hooks::open),
        section(
            Advanced,
            "import",
            tt("settings.import.title"),
            "download",
            tt("settings.search.import"),
        )
        .with_view(import::open),
        section(
            Product,
            "about",
            tt("settings.about.title"),
            "info",
            tt("settings.search.about"),
        )
        .with_view(super::diagnostics::open),
    ]
}

fn manage_providers(ctx: &PaneContext, route: &'static str) -> Button {
    let ctx = ctx.clone();
    button("manage", tt("workspace.pane.providers"))
        .on_click(move |_, window, cx| ctx.open_settings(route, window, cx))
}

fn provider_target(requested: Option<&str>) -> Option<&str> {
    match requested?.strip_prefix("providers/")? {
        scope @ ("search" | "image" | "local" | "subscriptions" | "acp") => Some(scope),
        _ => None,
    }
}

fn initial_section(requested: Option<&str>) -> &'static str {
    let key = match requested {
        Some("providers") => "models",
        _ if provider_target(requested).is_some() => "models",
        Some("stt") => "speech",
        Some("issues") => "trackers",
        Some("remote") => "ssh",
        Some("diagnostics") => "about",
        Some(key) => key,
        None => DEFAULT_SECTION,
    };
    sections()
        .into_iter()
        .find(|item| item.key == key)
        .map_or(DEFAULT_SECTION, |item| item.key)
}

struct Settings {
    ctx: PaneContext,
    section: String,
    search: Search,
    filter: Search,
    _device_changed: Subscription,
    child: Option<AnyView>,
    device: Entity<crate::preferences::Device>,
    preferences: Resource<UserPreferences>,
    notes: Option<Entity<memory::Notes>>,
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
            .medium()
            .leading_icon("search")
        });
        let filter = cx.new(|cx| {
            TextInput::single_line(
                Placeholder::Localized(|| tt("common.action.filter")),
                window,
                cx,
            )
            .regular()
            .leading_icon("search")
            .menu_search()
        });
        let device = crate::preferences::Device::shared(cx);
        let mut settings = Settings {
            section: initial_section(ctx.section.as_deref()).into(),
            ctx,
            search: Search::from_field(search, cx),
            filter: Search::from_field(filter, cx),
            _device_changed: cx.observe(&device, |_, _, cx| cx.notify()),
            child: None,
            device,
            preferences: Resource::default(),
            notes: None,
            edit: None,
            sandbox: Resource::default(),
            sandbox_form: None,
        };
        settings.load(window, cx);
        settings
    })
    .into()
}

impl Settings {
    fn load(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.child = sections()
            .into_iter()
            .find(|item| item.key == self.section)
            .and_then(|item| item.open)
            .map(|open| {
                let mut ctx = self.ctx.clone();
                ctx.section = Some(
                    provider_target(self.ctx.section.as_deref())
                        .unwrap_or(&self.section)
                        .to_owned(),
                );
                open(ctx, window, cx)
            });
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
        if self.section == key && provider_target(self.ctx.section.as_deref()).is_none() {
            return;
        }
        self.ctx.section = Some(key.into());
        self.edit = None;
        self.notes = None;
        self.sandbox_form = None;
        self.section = key.into();
        self.load(window, cx);
        cx.notify();
    }

    fn navigation(&self, wide: bool, cx: &mut Context<Self>) -> AnyElement {
        let theme = Theme::current();

        if !wide {
            let choices = sections();
            let label = choices
                .iter()
                .find(|item| item.key == self.section)
                .map_or(tt("pane.settings.title"), |item| item.label);
            let query = self.filter.query(cx);
            let mut menu = pane::select_menu("settings-sections", label)
                .field(gpui::relative(1.))
                .search(self.filter.field.clone())
                .on_open(cx.listener(|this, _, window, cx| {
                    this.filter
                        .field
                        .update(cx, |input, cx| input.set_value("", window, cx));
                    cx.notify();
                }));
            let mut matches = choices
                .into_iter()
                .filter(|item| item.matches(&query))
                .peekable();
            if matches.peek().is_none() {
                menu = menu.item(menu_item(tt("common.filter.empty")).disabled(true));
            }
            for item in matches {
                menu = menu.item(
                    menu_item(item.label)
                        .selected(self.section == item.key)
                        .on_click(cx.listener(move |this, _, window, cx| {
                            this.select(item.key, window, cx)
                        })),
                );
            }
            return div()
                .debug_selector(|| "settings-compact".into())
                .flex_none()
                .p(px(12.))
                .border_b_1()
                .border_color(theme.line)
                .child(menu)
                .into_any_element();
        }
        let query = self.search.query(cx);
        let mut list = pane::body("settings-sections")
            .debug_selector(|| "settings-navigation".into())
            .flex_none()
            .flex_basis(px(200.))
            .h_full()
            .gap(px(2.))
            .border_r_1()
            .border_color(theme.line)
            .child(
                div()
                    .flex_none()
                    .mb(px(8.))
                    .child(self.search.field.clone()),
            );
        let mut group = None;
        for item in sections().into_iter().filter(|item| item.matches(&query)) {
            if group.is_some_and(|previous| item.group != previous) {
                list = list.child(
                    div()
                        .flex_none()
                        .mx(px(-12.))
                        .my(px(6.))
                        .h(px(1.))
                        .bg(theme.line),
                );
            }
            group = Some(item.group);
            let current = item.key == self.section;
            list = list.child(
                list_action(pane::item(item.key))
                    .debug_selector(move || format!("settings-section-{}", item.key))
                    .when(current, |view| {
                        view.bg(theme.hover)
                            .text_color(theme.strong)
                            .when(theme.control_radius == px(0.), |row| {
                                row.border_l_2().border_color(theme.accent)
                            })
                    })
                    .child(icon(
                        item.glyph,
                        14.,
                        if current { theme.strong } else { theme.text },
                    ))
                    .child(div().min_w_0().truncate().child(item.label))
                    .on_click(
                        cx.listener(move |this, _, window, cx| this.select(item.key, window, cx)),
                    ),
            );
        }
        list.when(group.is_none(), |list| {
            list.child(
                div()
                    .px(px(9.))
                    .py(px(8.))
                    .text_size(px(12.))
                    .text_color(theme.muted)
                    .child(tt("common.filter.empty")),
            )
        })
        .into_any_element()
    }

    fn content(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let gutter = if window.viewport_size().width < px(SETTINGS_SMALL) {
            16.
        } else {
            28.
        };
        if let Some(child) = &self.child {
            // Child panes own their scroll area and already inset their content on each side.
            return column()
                .relative()
                .flex_1()
                .min_w_0()
                .min_h_0()
                .overflow_hidden()
                .px(px(gutter - PANE_PADDING))
                .pt(px(20. - PANE_PADDING))
                .pb(px(32. - PANE_PADDING))
                .child(child.clone())
                .into_any_element();
        }
        let body = pane::body(SharedString::from(self.section.clone()))
            .debug_selector(|| "settings-content".into())
            .px(px(gutter))
            .pt(px(20.))
            .pb(px(32.));
        match self.section.as_str() {
            "appearance" => body.child(self.device_options(cx)),
            "sandbox" => body.child(self.sandbox_options(window, cx)),
            "sessions" | "memory" => body
                .when(self.section == "sessions", |body| {
                    body.child(self.device_options(cx))
                })
                .child(self.preference_options(cx)),
            _ => body.child(pane::empty(
                "settings",
                tt("common.status.unsupportedBuild"),
                tt("settings.section.unavailable"),
            )),
        }
        .into_any_element()
    }
}

impl Render for Settings {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let wide = window.viewport_size().width >= px(SETTINGS_WIDE);
        pane::frame()
            .when(wide, |view| view.flex_row())
            .child(self.navigation(wide, cx))
            .child(self.content(window, cx))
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
        assert!(
            entries
                .iter()
                .any(|item| item.key == "models" && item.matches(tt("models.catalog.title")))
        );
        assert!(
            entries
                .iter()
                .any(|item| item.key == "tts" && item.matches(tt("speech.readAloud.title")))
        );
        assert!(!entries[0].matches("hooks"));
        for item in entries {
            assert!(item.matches(""));
        }
    }

    #[test]
    fn direct_links_resolve_to_the_active_section_or_appearance() {
        assert_eq!(initial_section(None), "appearance");
        assert_eq!(initial_section(Some("unknown")), "appearance");
        for (alias, key) in [
            ("providers", "models"),
            ("stt", "speech"),
            ("issues", "trackers"),
            ("remote", "ssh"),
            ("diagnostics", "about"),
        ] {
            assert_eq!(initial_section(Some(alias)), key);
        }
        for entry in sections() {
            assert_eq!(initial_section(Some(entry.key)), entry.key);
        }
    }

    #[test]
    fn provider_destinations_keep_their_scope_distinct_from_settings_keys() {
        for scope in ["search", "image", "local", "subscriptions", "acp"] {
            let route = format!("providers/{scope}");
            assert_eq!(initial_section(Some(&route)), "models");
            assert_eq!(provider_target(Some(&route)), Some(scope));
        }
        assert_eq!(initial_section(Some("search")), "search");
        assert_eq!(provider_target(Some("search")), None);
        assert_eq!(initial_section(Some("providers/unknown")), DEFAULT_SECTION);
    }

    #[test]
    fn all_non_preference_sections_mount_as_inline_views() {
        let mut keys = std::collections::HashSet::new();
        for entry in sections() {
            assert!(keys.insert(entry.key), "duplicate section {}", entry.key);
            let local = matches!(entry.key, "appearance" | "sessions" | "memory" | "sandbox");
            assert_eq!(entry.open.is_some(), !local, "{}", entry.key);
        }
    }
}
