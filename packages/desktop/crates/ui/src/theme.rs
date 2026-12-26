use gpui::{App, Rgba, Subscription, Window, WindowAppearance, rgb};
use std::cell::Cell;

#[derive(Clone, Copy)]
struct ThemeStore {
    mode: &'static str,
    system_dark: bool,
    palette: Theme,
    revision: u64,
}

thread_local! {
    // The application owns one GPUI thread. Independent test apps run on separate threads.
    static STORE: Cell<ThemeStore> = Cell::new(ThemeStore {
        mode: "system",
        system_dark: false,
        palette: Theme::light(),
        revision: 0,
    });
}

impl ThemeStore {
    fn update(change: impl FnOnce(&mut Self)) -> bool {
        let mut store = STORE.get();
        let previous = store.palette;
        change(&mut store);
        store.palette = match store.mode {
            "dark" => Theme::dark(),
            "light" => Theme::light(),
            _ if store.system_dark => Theme::dark(),
            _ => Theme::light(),
        };
        let changed = previous != store.palette;
        if changed {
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
        let scheme = if theme == Self::dark() {
            "dark"
        } else {
            "light"
        };
        let font = r#"-apple-system, BlinkMacSystemFont, ui-sans-serif, system-ui, "Helvetica Neue", sans-serif"#;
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
            ("scheme", scheme),
            ("font", font),
            ("control", "6px"),
            ("box", "10px"),
            ("panel", "12px"),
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

    /// Return the macOS dark palette with small-label contrast corrections.
    pub fn dark() -> Self {
        Self {
            ground: rgb(0x1e1e1e),
            surface: rgb(0x282828),
            hover: rgb(0x323232),
            raised: rgb(0x3c3c3c),
            line: rgb(0x333333),
            line_strong: rgb(0x484848),
            divider: rgb(0x2c2c2c),
            text: rgb(0xe5e5e5),
            // Selected rows use the raised surface.
            muted: rgb(0xa6a6ab),
            dimmed: rgb(0x7c7c80),
            strong: rgb(0xffffff),
            disabled: rgb(0x58585c),
            // Accent and error text need 4.5:1 on the panel surface.
            accent: rgb(0x1690ff),
            accent_hover: rgb(0x409cff),
            // White labels lose contrast on the blue hover surface.
            on_accent: rgb(0x000000),
            ok: rgb(0x30d158),
            bad: rgb(0xff4e43),
            warn: rgb(0xffd60a),
            orange: rgb(0xff9f0a),
            cyan: rgb(0x64d2ff),
            pink: rgb(0xff375f),
            violet: rgb(0xbf5af2),
        }
    }

    /// Return the macOS light palette with small-label contrast corrections.
    pub fn light() -> Self {
        Self {
            ground: rgb(0xececec),
            surface: rgb(0xf6f6f6),
            hover: rgb(0xe3e3e3),
            raised: rgb(0xffffff),
            line: rgb(0xd9d9d9),
            line_strong: rgb(0xc2c2c2),
            divider: rgb(0xe0e0e0),
            text: rgb(0x1d1d1f),
            // Small muted labels sit on hover surfaces as well as white.
            muted: rgb(0x65656a),
            dimmed: rgb(0x8e8e93),
            strong: rgb(0x000000),
            disabled: rgb(0xb0b0b5),
            // Accent and success labels need 4.5:1 on the panel surface.
            accent: rgb(0x006de4),
            accent_hover: rgb(0x0062cc),
            on_accent: rgb(0xffffff),
            ok: rgb(0x1f8236),
            bad: rgb(0xd70015),
            warn: rgb(0xb25000),
            orange: rgb(0xc93400),
            cyan: rgb(0x0071a4),
            pink: rgb(0xd30f45),
            violet: rgb(0x8944ab),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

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
