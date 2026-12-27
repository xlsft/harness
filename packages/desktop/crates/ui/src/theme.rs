mod catalog;

pub use catalog::{PALETTES, Palette};

use gpui::{App, Rgba, Subscription, Window, WindowAppearance};
use std::cell::Cell;

#[derive(Clone, Copy)]
struct ThemeStore {
    mode: &'static str,
    system_dark: bool,
    light: &'static Palette,
    dark: &'static Palette,
    palette: Theme,
    revision: u64,
}

thread_local! {
    // The application owns one GPUI thread. Independent test apps run on separate threads.
    static STORE: Cell<ThemeStore> = Cell::new(ThemeStore::default());
}

impl Default for ThemeStore {
    fn default() -> Self {
        let light = Palette::find("light", "xlsft-light").expect("built-in light palette");
        let dark = Palette::find("dark", "xlsft-dark").expect("built-in dark palette");
        Self {
            mode: "system",
            system_dark: false,
            light,
            dark,
            palette: light.tokens(),
            revision: 0,
        }
    }
}

impl ThemeStore {
    fn selected(&self, mode: &str) -> &'static Palette {
        match mode {
            "light" => self.light,
            "dark" => self.dark,
            _ if self.system_dark => self.dark,
            _ => self.light,
        }
    }

    fn select(mode: &str, id: &str) -> bool {
        let Some(next) = Palette::find(mode, id) else {
            return false;
        };
        if Palette::active(mode).id == id {
            return false;
        }
        Self::update(|store| {
            if mode == "light" {
                store.light = next;
            } else {
                store.dark = next;
            }
        });
        true
    }

    fn update(change: impl FnOnce(&mut Self)) -> bool {
        let mut store = STORE.get();
        let previous = store.selected(store.mode);
        change(&mut store);
        let selected = store.selected(store.mode);
        let changed = previous.id != selected.id;
        if changed {
            store.palette = selected.tokens();
            store.revision = store.revision.wrapping_add(1);
        }
        STORE.set(store);
        changed
    }

    fn appearance(appearance: WindowAppearance) -> bool {
        Self::update(|store| {
            store.system_dark = matches!(
                appearance,
                WindowAppearance::Dark | WindowAppearance::VibrantDark
            );
        })
    }
}

/// Surface, foreground and semantic tokens shared by native controls.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Theme {
    pub control_radius: gpui::Pixels,
    pub box_radius: gpui::Pixels,
    pub panel_radius: gpui::Pixels,
    pub ground: Rgba,
    pub surface: Rgba,
    pub hover: Rgba,
    pub raised: Rgba,
    pub line: Rgba,
    pub line_strong: Rgba,
    pub divider: Rgba,
    pub text: Rgba,
    pub muted: Rgba,
    pub dimmed: Rgba,
    pub strong: Rgba,
    pub disabled: Rgba,
    pub accent: Rgba,
    pub accent_hover: Rgba,
    pub on_accent: Rgba,
    pub ok: Rgba,
    pub bad: Rgba,
    pub warn: Rgba,
    pub orange: Rgba,
    pub cyan: Rgba,
    pub pink: Rgba,
    pub violet: Rgba,
}

impl Theme {
    /// Resolve the current tokens at render time, including inside overlays and dialogs.
    pub fn current() -> Self {
        STORE.get().palette
    }

    /// Serialize public presentation tokens for standalone Harness pages.
    pub fn page_tokens() -> impl Iterator<Item = (&'static str, String)> {
        let theme = Self::current();
        let palette = Palette::active(Self::kind());
        let colors = [
            ("ground", theme.ground),
            ("surface", theme.surface),
            ("hover", theme.hover),
            ("raised", theme.raised),
            ("line", theme.line),
            ("line-strong", theme.line_strong),
            ("text", theme.text),
            ("strong", theme.strong),
            ("muted", theme.muted),
            ("accent", theme.accent),
            ("on-accent", theme.on_accent),
            ("ok", theme.ok),
            ("bad", theme.bad),
        ];
        [
            ("scheme", palette.mode),
            ("font", palette.font("sans")),
            ("control", palette.radius("control")),
            ("box", palette.radius("box")),
            ("panel", palette.radius("panel")),
        ]
        .into_iter()
        .map(|(key, value)| (key, value.to_owned()))
        .chain(
            colors
                .into_iter()
                .map(|(key, value)| (key, format!("#{:06x}", u32::from(value) >> 8))),
        )
    }

    /// Invalidate cached presentation data only when the effective palette changes.
    pub fn revision() -> u64 {
        STORE.get().revision
    }

    /// Follow the system even while an explicit device preference masks its appearance.
    pub fn observe(window: &Window) -> Subscription {
        ThemeStore::appearance(window.appearance());
        window.observe_window_appearance(|window, cx| {
            if ThemeStore::appearance(window.appearance()) {
                cx.refresh_windows();
            }
        })
    }

    /// Return the device preference currently applied to native windows.
    pub fn mode() -> &'static str {
        STORE.get().mode
    }

    /// Apply an acknowledged preference and invalidate all views when it changes.
    pub fn apply(value: &str, cx: &mut App) {
        let previous = Self::mode();
        Self::set_mode(value);
        if Self::mode() != previous {
            cx.refresh_windows();
        }
    }

    /// Set the initial preference before mounting a view.
    pub fn set_mode(value: &str) {
        ThemeStore::update(|store| {
            store.mode = match value {
                "dark" => "dark",
                "light" => "light",
                _ => "system",
            };
        });
    }

    /// Resolve the effective mode after applying the system appearance.
    pub fn kind() -> &'static str {
        let store = STORE.get();
        store.selected(store.mode).mode
    }

    /// Return the selected scheme identifier for a light or dark slot.
    pub fn palette(mode: &str) -> &'static str {
        Palette::active(mode).id
    }

    /// Select a matching built-in scheme. Reject unknown IDs and mismatched modes.
    pub fn set_palette(mode: &str, id: &str, cx: &mut App) -> bool {
        let changed = ThemeStore::select(mode, id);
        if changed {
            cx.refresh_windows();
        }
        changed
    }

    /// Return the macOS dark palette with small-label contrast corrections.
    pub fn dark() -> Self {
        Palette::find("dark", "macos-contrast-dark")
            .expect("macOS contrast palette")
            .tokens()
    }

    /// Return the macOS light palette with small-label contrast corrections.
    pub fn light() -> Self {
        Palette::find("light", "macos-contrast-light")
            .expect("macOS contrast palette")
            .tokens()
    }

    #[cfg(test)]
    pub(crate) fn use_contrast_palettes() {
        ThemeStore::select("dark", "macos-contrast-dark");
        ThemeStore::select("light", "macos-contrast-light");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn built_in_schemes_preserve_names_and_original_colors() {
        let mut ids = std::collections::BTreeSet::new();
        for palette in PALETTES.iter() {
            assert!(ids.insert(palette.id));
            assert!(!palette.name.is_empty());
            assert!(matches!(palette.mode, "dark" | "light"));
            let colors = palette.tokens();
            assert_eq!(
                palette.swatches,
                [colors.ground, colors.surface, colors.text, colors.accent]
            );
            assert!(palette.color("chart-5").is_some());
            assert!(palette.color("graphite-950").is_some());
        }
        assert_eq!(ids.len(), 12);
        let original = Palette::find("dark", "macos-dark").unwrap().tokens();
        assert_eq!(original.accent, gpui::rgb(0x0a84ff));
        assert_eq!(original.on_accent, gpui::rgb(0xffffff));
        assert_ne!(original.accent, Theme::dark().accent);
    }

    #[test]
    fn selection_tracks_both_slots_without_invalidating_the_inactive_one() {
        assert_eq!(Theme::palette("light"), "xlsft-light");
        assert_eq!(Theme::palette("dark"), "xlsft-dark");
        Theme::set_mode("light");
        assert_eq!(Theme::kind(), "light");
        assert_eq!(Theme::current().accent, gpui::rgb(0x1f6feb));
        let before = Theme::revision();
        assert!(!ThemeStore::select("dark", "macos-light"));
        assert!(!ThemeStore::select("light", "missing"));
        assert!(!ThemeStore::select("system", "xlsft-light"));
        assert!(ThemeStore::select("dark", "macos-dark"));
        assert!(!ThemeStore::select("dark", "macos-dark"));
        assert_eq!(Theme::revision(), before);
        ThemeStore::appearance(WindowAppearance::Dark);
        Theme::set_mode("system");
        assert_eq!(Theme::kind(), "dark");
        assert_eq!(Theme::current().accent, gpui::rgb(0x0a84ff));
        assert_eq!(Theme::revision(), before.wrapping_add(1));
        assert!(ThemeStore::select("dark", "xlsft-dark"));
        assert_eq!(Theme::current().accent, gpui::rgb(0x2b7fff));
        assert_eq!(Theme::revision(), before.wrapping_add(2));
    }

    #[test]
    fn native_corners_follow_live_palette_changes_and_reset_to_square() {
        Theme::set_mode("dark");
        for (id, expected) in [
            ("macos-dark", [6., 10., 12.]),
            ("cloudy-morning-dark", [8., 12., 16.]),
            ("xlsft-dark", [0., 0., 0.]),
        ] {
            ThemeStore::select("dark", id);
            let theme = Theme::current();
            assert_eq!(
                [theme.control_radius, theme.box_radius, theme.panel_radius],
                expected.map(gpui::px)
            );
        }
        STORE.set(ThemeStore::default());
    }

    #[test]
    fn standalone_pages_follow_the_effective_scheme_including_fonts_and_radii() {
        for palette in PALETTES.iter() {
            ThemeStore::select(palette.mode, palette.id);
            Theme::set_mode(palette.mode);
            let tokens: std::collections::BTreeMap<_, _> = Theme::page_tokens().collect();
            assert_eq!(tokens.len(), 18);
            assert_eq!(tokens["scheme"], palette.mode);
            assert_eq!(tokens["font"], palette.font("sans"));
            for role in ["control", "box", "panel"] {
                assert_eq!(tokens[role], palette.radius(role));
            }
            assert_eq!(
                tokens["ground"],
                format!("#{:06x}", u32::from(palette.tokens().ground) >> 8)
            );
        }
        STORE.set(ThemeStore::default());
    }

    fn luminance(color: Rgba) -> f32 {
        let linear = |value: f32| {
            if value <= 0.04045 {
                value / 12.92
            } else {
                ((value + 0.055) / 1.055).powf(2.4)
            }
        };
        0.2126 * linear(color.r) + 0.7152 * linear(color.g) + 0.0722 * linear(color.b)
    }

    #[test]
    fn small_labels_keep_contrast_across_interaction_states() {
        for theme in [Theme::dark(), Theme::light()] {
            for (label, fill) in [
                (theme.text, theme.ground),
                (theme.muted, theme.surface),
                (theme.muted, theme.hover),
                (theme.muted, theme.raised),
                (theme.accent, theme.surface),
                (theme.ok, theme.surface),
                (theme.bad, theme.surface),
                (theme.warn, theme.surface),
                (theme.cyan, theme.surface),
                (theme.on_accent, theme.accent),
                (theme.on_accent, theme.accent_hover),
                (theme.ground, theme.strong),
            ] {
                let a = luminance(label);
                let b = luminance(fill);
                assert!(
                    (a.max(b) + 0.05) / (a.min(b) + 0.05) >= 4.5,
                    "{label:?} on {fill:?}"
                );
            }
        }
    }

    #[test]
    fn revision_tracks_effective_colors_independently_of_device_mode() {
        Theme::set_mode("light");
        let before = Theme::revision();
        ThemeStore::appearance(WindowAppearance::Dark);
        assert_eq!(Theme::revision(), before);
        Theme::set_mode("system");
        let dark = Theme::revision();
        assert_ne!(dark, before);
        Theme::set_mode("dark");
        assert_eq!(Theme::revision(), dark);
        Theme::set_mode("system");
        ThemeStore::appearance(WindowAppearance::Light);
        assert_ne!(Theme::revision(), dark);
    }

    #[test]
    fn device_mode_can_override_and_release_the_system_appearance() {
        Theme::use_contrast_palettes();
        Theme::set_mode("system");
        ThemeStore::appearance(WindowAppearance::Dark);
        assert_eq!(Theme::current(), Theme::dark());
        Theme::set_mode("light");
        assert_eq!(Theme::current(), Theme::light());
        assert!(!ThemeStore::appearance(WindowAppearance::VibrantDark));
        Theme::set_mode("dark");
        assert!(!ThemeStore::appearance(WindowAppearance::VibrantLight));
        assert_eq!(Theme::current(), Theme::dark());
        Theme::set_mode("");
        assert_eq!(Theme::mode(), "system");
        assert_eq!(Theme::current(), Theme::light());
        assert!(ThemeStore::appearance(WindowAppearance::VibrantDark));
        assert_eq!(Theme::current(), Theme::dark());
        assert!(ThemeStore::appearance(WindowAppearance::VibrantLight));
        assert_eq!(Theme::current(), Theme::light());
    }
}
