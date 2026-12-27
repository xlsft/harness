//! The built-in color schemes, in the order used by the appearance picker.

use super::{STORE, Theme};
use gpui::{Rgba, rgb};
use serde::Deserialize;
use std::{collections::BTreeMap, sync::LazyLock};

#[derive(Deserialize)]
struct Source<'a> {
    id: &'a str,
    name: &'a str,
    kind: &'a str,
    #[serde(borrow)]
    tokens: BTreeMap<&'a str, &'a str>,
    #[serde(default, borrow)]
    radius: BTreeMap<&'a str, &'a str>,
    #[serde(default, borrow)]
    fonts: BTreeMap<&'a str, String>,
}

/// A built-in color scheme and its settings preview.
#[derive(Clone, Debug)]
pub struct Palette {
    /// Device preference identifier, independent of the display name.
    pub id: &'static str,
    /// Original scheme name.
    pub name: &'static str,
    /// The light or dark slot accepting this scheme.
    pub mode: &'static str,
    /// Preview colors ordered by background, surface, text and accent.
    pub swatches: [Rgba; 4],
    colors: BTreeMap<&'static str, Rgba>,
    radius: BTreeMap<&'static str, &'static str>,
    fonts: BTreeMap<&'static str, String>,
}

impl Palette {
    fn parse(json: &'static str) -> Self {
        let source: Source<'static> =
            serde_json::from_str(json).expect("embedded appearance scheme");
        let colors: BTreeMap<_, _> = source
            .tokens
            .into_iter()
            .map(|(name, value)| {
                let hex = value.strip_prefix('#').expect("palette color needs #");
                assert_eq!(hex.len(), 6, "expected an opaque RGB color");
                (
                    name,
                    rgb(u32::from_str_radix(hex, 16).expect("RGB palette token")),
                )
            })
            .collect();
        Self {
            id: source.id,
            name: source.name,
            mode: source.kind,
            radius: source.radius,
            fonts: source.fonts,
            swatches: Self::preview(&colors),
            colors,
        }
    }

    fn preview(colors: &BTreeMap<&str, Rgba>) -> [Rgba; 4] {
        ["ground", "surface", "text", "accent"].map(|token| colors[token])
    }

    fn contrast(
        &self,
        id: &'static str,
        name: &'static str,
        changes: &[(&'static str, u32)],
    ) -> Self {
        let mut colors = self.colors.clone();
        for &(token, value) in changes {
            *colors.get_mut(token).expect("known contrast token") = rgb(value);
        }
        Self {
            id,
            name,
            mode: self.mode,
            radius: self.radius.clone(),
            fonts: self.fonts.clone(),
            swatches: Self::preview(&colors),
            colors,
        }
    }

    /// Return the saved scheme for a slot, or the current system slot for automatic mode.
    pub fn active(mode: &str) -> &'static Self {
        STORE.get().selected(mode)
    }

    /// Read a catalog color, including the chart series and graphite scale.
    pub fn color(&self, token: &str) -> Option<Rgba> {
        self.colors.get(token).copied()
    }

    /// Return the CSS length for a corner role. Omitted roles are square.
    pub fn radius(&self, role: &str) -> &'static str {
        self.radius.get(role).copied().unwrap_or("0px")
    }

    /// Return the font stack for an embedded page, including the legacy defaults.
    pub fn font(&self, role: &str) -> &str {
        if let Some(stack) = self.fonts.get(role) {
            return stack;
        }
        match role {
            "display" => "'Cascadia Code', 'JetBrains Mono', ui-monospace, monospace",
            "terminal" => {
                "'CaskaydiaCove Nerd Font', 'Cascadia Mono', 'Cascadia Code', 'JetBrains Mono', ui-monospace, monospace"
            }
            _ => "'Cascadia Mono', 'Cascadia Code', 'JetBrains Mono', ui-monospace, monospace",
        }
    }

    /// Resolve the exact native control colors for a settings preview.
    pub fn tokens(&self) -> Theme {
        let c = &self.colors;
        let radius = |role| {
            let value = self
                .radius(role)
                .strip_suffix("px")
                .expect("built-in pixel radius");
            gpui::px(value.parse().expect("numeric built-in radius"))
        };
        Theme {
            control_radius: radius("control"),
            box_radius: radius("box"),
            panel_radius: radius("panel"),
            ground: c["ground"],
            surface: c["surface"],
            hover: c["hover"],
            raised: c["raised"],
            line: c["line"],
            line_strong: c["line-strong"],
            divider: c["divider"],
            text: c["text"],
            muted: c["muted"],
            dimmed: c["dimmed"],
            strong: c["strong"],
            disabled: c["disabled"],
            accent: c["accent"],
            accent_hover: c["accent-hover"],
            on_accent: c["on-accent"],
            ok: c["ok"],
            bad: c["bad"],
            warn: c["warn"],
            orange: c["orange"],
            cyan: c["cyan"],
            pink: c["pink"],
            violet: c["violet"],
        }
    }

    pub(super) fn find(mode: &str, id: &str) -> Option<&'static Self> {
        PALETTES
            .iter()
            .find(|entry| entry.id == id && entry.mode == mode)
    }
}

macro_rules! scheme {
    ($id:literal) => {
        Palette::parse(include_str!(concat!(
            "../../../../../legacy/web/app/themes/",
            $id,
            ".json"
        )))
    };
}

/// Ten shared originals followed by two contrast-adjusted macOS alternatives.
pub static PALETTES: LazyLock<[Palette; 12]> = LazyLock::new(|| {
    let dark = scheme!("macos-dark");
    let light = scheme!("macos-light");
    // Small text remains readable on raised rows and on accent hover surfaces.
    let contrast_dark = dark.contrast(
        "macos-contrast-dark",
        "macOS Contrast Dark",
        &[
            ("muted", 0xa6a6ab),
            ("accent", 0x1690ff),
            ("on-accent", 0x000000),
            ("bad", 0xff4e43),
        ],
    );
    let contrast_light = light.contrast(
        "macos-contrast-light",
        "macOS Contrast Light",
        &[("muted", 0x65656a), ("accent", 0x006de4), ("ok", 0x1f8236)],
    );
    [
        scheme!("xlsft-dark"),
        scheme!("xlsft-light"),
        dark,
        light,
        scheme!("cloudy-morning-dark"),
        scheme!("cloudy-morning-light"),
        scheme!("colorblind-red-green-dark"),
        scheme!("colorblind-red-green-light"),
        scheme!("colorblind-blue-yellow-dark"),
        scheme!("colorblind-blue-yellow-light"),
        contrast_dark,
        contrast_light,
    ]
});
