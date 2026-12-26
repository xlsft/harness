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
    AnyElement, AnyView, App, Context, Entity, SharedString, Subscription, Window, canvas, div,
    prelude::*, px,
};
use harness_input::{Changed, Placeholder, TextInput};
use harness_locales::tt;
use harness_ui::{Theme, icon, list_action, menu_item, pane, tooltip};
use harness_wire::harness::agent::v1::{DeviceSettings, GetSandboxStatusResponse, UserPreferences};

use super::{Pane, PaneContext, resource::Resource};

const SETTINGS_WIDE: f32 = 768.;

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
        ),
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
        ),
        section(
            Agent,
            "tts",
            tt("speech.readAloud.title"),
            "speaker",
            tt("settings.search.tts"),
        ),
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
        ),
        section(
            Integrations,
            "cloud",
            tt("remote.cloud"),
            "box",
            tt("settings.search.cloud"),
        ),
        section(
            Integrations,
            "ssh",
            tt("remote.hosts"),
            "terminal",
            tt("settings.search.ssh"),
        ),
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
        ),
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
        ),
    ]
}

struct Settings {
    ctx: PaneContext,
    section: String,
    search: Entity<TextInput>,
    _changed: Subscription,
    _device_changed: Subscription,
    child: Option<AnyView>,
    wide: bool,
    device: Resource<DeviceSettings>,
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
        });
        let mut settings = Settings {
            section: ctx.section.clone().unwrap_or_else(|| "appearance".into()),
            ctx,
            _changed: cx.subscribe(&search, |_, _, _: &Changed, cx| cx.notify()),
            _device_changed: cx.observe_global::<crate::preferences::Device>(|_, cx| cx.notify()),
            child: None,
            search,
            wide: false,
            device: Resource::default(),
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
                ctx.section = Some(self.section.clone());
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
        if self.section == key {
            return;
        }
        match Pane::settings(key) {
            Pane::Settings => {
                self.edit = None;
                self.notes = None;
                self.sandbox_form = None;
                self.section = key.into();
                self.load(window, cx);
                cx.notify();
            }
            pane => self.ctx.open_target(pane, key, window, cx),
        }
    }

    fn navigation(&self, theme: Theme, cx: &mut Context<Self>) -> AnyElement {
        if !self.wide {
            let choices = sections();
            let label = choices
                .iter()
                .find(|item| item.key == self.section)
                .map_or(tt("pane.settings.title"), |item| item.label);
            let mut menu = pane::select_menu("settings-sections", label, theme);
            let mut group = None;
            for item in choices {
                if group.is_some_and(|previous| item.group != previous) {
                    menu = menu.separator();
                }
                group = Some(item.group);
                let enabled = self.ctx.can_open(Pane::settings(item.key), cx);
                let mut entry = menu_item(item.label)
                    .icon(item.glyph)
                    .selected(self.section == item.key);
                if !enabled {
                    entry = entry
                        .disabled(true)
                        .description(tt("settings.sessions.openRequired"));
                }
                menu = menu.item(entry.on_click(
                    cx.listener(move |this, _, window, cx| this.select(item.key, window, cx)),
                ));
            }
            return pane::toolbar(theme).child(menu).into_any_element();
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
        let mut group = None;
        for item in sections().into_iter().filter(|item| item.matches(query)) {
            if group.is_some_and(|previous| item.group != previous) {
                list = list.child(div().flex_none().my(px(6.)).h(px(1.)).bg(theme.divider));
            }
            group = Some(item.group);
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
        list.when(group.is_none(), |list| {
            list.child(tt("common.filter.empty"))
        })
        .into_any_element()
    }

    fn content(&mut self, theme: Theme, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        if let Some(child) = &self.child {
            return child.clone().into_any_element();
        }
        let body = pane::body(SharedString::from(self.section.clone()), theme)
            .px(px(if self.wide { 28. } else { 16. }))
            .pt(px(20.))
            .pb(px(32.));
        match self.section.as_str() {
            "appearance" => body.child(self.device_options(theme, cx)),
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
        assert_eq!(
            entries.iter().any(|item| item.key == "speech"),
            Pane::settings("speech") != Pane::Settings
        );
        for item in entries {
            assert!(item.matches(""));
        }
    }
}
