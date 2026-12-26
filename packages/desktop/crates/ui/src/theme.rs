use gpui::{Rgba, WindowAppearance, rgb};
use std::cell::Cell;

thread_local! {
    // GPUI renders every window on the application thread.
    static MODE: Cell<&'static str> = const { Cell::new("system") };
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
    /// Return the device preference currently applied to native windows.
    pub fn mode() -> &'static str {
        MODE.get()
    }

    /// Apply the acknowledged device setting and report whether windows need a refresh.
    pub fn set_mode(value: &str) -> bool {
        let mode = match value {
            "dark" => "dark",
            "light" => "light",
            _ => "system",
        };
        MODE.replace(mode) != mode
    }

    /// Resolve a device override or follow live system appearance.
    pub fn from_appearance(appearance: WindowAppearance) -> Self {
        match Self::mode() {
            "light" => return Self::light(),
            "dark" => return Self::dark(),
            _ => {}
        }
        match appearance {
            WindowAppearance::Dark | WindowAppearance::VibrantDark => Self::dark(),
            WindowAppearance::Light | WindowAppearance::VibrantLight => Self::light(),
        }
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
    fn device_mode_can_override_and_release_the_system_appearance() {
        assert!(Theme::set_mode("light"));
        assert!(!Theme::set_mode("light"));
        assert_eq!(
            Theme::from_appearance(WindowAppearance::Dark),
            Theme::light()
        );
        assert!(Theme::set_mode("dark"));
        assert_eq!(
            Theme::from_appearance(WindowAppearance::Light),
            Theme::dark()
        );
        assert!(Theme::set_mode(""));
        assert_eq!(Theme::mode(), "system");
        assert_eq!(
            Theme::from_appearance(WindowAppearance::Light),
            Theme::light()
        );
    }

    #[test]
    fn vibrant_windows_keep_their_base_palette() {
        assert_eq!(
            Theme::from_appearance(WindowAppearance::VibrantDark),
            Theme::dark()
        );
        assert_eq!(
            Theme::from_appearance(WindowAppearance::VibrantLight),
            Theme::light()
        );
    }
}
