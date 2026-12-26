use gpui::{Rgba, WindowAppearance, rgb};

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
    /// Resolve system appearance without retaining a window handle.
    pub fn from_appearance(appearance: WindowAppearance) -> Self {
        match appearance {
            WindowAppearance::Dark | WindowAppearance::VibrantDark => Self::dark(),
            WindowAppearance::Light | WindowAppearance::VibrantLight => Self::light(),
        }
    }

    /// Return the xlsft dark palette.
    pub fn dark() -> Self {
        Self {
            ground: rgb(0x000000),
            surface: rgb(0x0a0a0a),
            hover: rgb(0x131313),
            raised: rgb(0x1c1c1c),
            line: rgb(0x2b2b2b),
            line_strong: rgb(0x454545),
            divider: rgb(0x5c5c5c),
            text: rgb(0xd4d4d4),
            muted: rgb(0x8f8f8f),
            dimmed: rgb(0x737373),
            strong: rgb(0xffffff),
            disabled: rgb(0x5c5c5c),
            accent: rgb(0x2b7fff),
            accent_hover: rgb(0x8ec5ff),
            // White labels lose contrast on the bright blue hover surface.
            on_accent: rgb(0x000000),
            ok: rgb(0x00bc7d),
            bad: rgb(0xff2056),
            warn: rgb(0xfe9a00),
            orange: rgb(0xfe6e00),
            cyan: rgb(0x00b8db),
            pink: rgb(0xf6339a),
            violet: rgb(0x8e51ff),
        }
    }

    /// Return the xlsft light palette with contrast-adjusted small labels.
    pub fn light() -> Self {
        Self {
            ground: rgb(0xffffff),
            surface: rgb(0xfafafa),
            hover: rgb(0xf2f2f2),
            raised: rgb(0xebebeb),
            line: rgb(0xe3e3e3),
            line_strong: rgb(0xc7c7c7),
            divider: rgb(0xa8a8a8),
            text: rgb(0x2b2b2b),
            muted: rgb(0x6a6a6a),
            dimmed: rgb(0x8a8a8a),
            strong: rgb(0x000000),
            disabled: rgb(0xb0b0b0),
            accent: rgb(0x1f6de8),
            accent_hover: rgb(0x0b4fc2),
            on_accent: rgb(0xffffff),
            ok: rgb(0x008454),
            bad: rgb(0xe0003f),
            warn: rgb(0xaa6100),
            orange: rgb(0xd95a00),
            cyan: rgb(0x007e96),
            pink: rgb(0xd01f7c),
            violet: rgb(0x6e3ae6),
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
