use crate::{Theme, masks::MASKS};
use gpui::{
    Animation, AnimationExt as _, App, AssetSource, Div, ElementId, Rgba, SharedString, Svg,
    Transformation, Window, div, percentage, prelude::*, px, svg,
};
use std::{borrow::Cow, time::Duration};

const SPINNER_PERIOD: Duration = Duration::from_millis(900);

/// Embedded Harness SVG masks for GPUI's application asset source.
pub struct Icons;

impl AssetSource for Icons {
    fn load(&self, path: &str) -> gpui::Result<Option<Cow<'static, [u8]>>> {
        Ok(MASKS
            .binary_search_by_key(&path, |(key, _)| *key)
            .ok()
            .map(|index| Cow::Borrowed(MASKS[index].1.as_bytes())))
    }

    fn list(&self, path: &str) -> gpui::Result<Vec<SharedString>> {
        Ok(MASKS
            .iter()
            .filter(|(key, _)| key.starts_with(path))
            .map(|(key, _)| SharedString::from(*key))
            .collect())
    }
}

/// Look up a design icon by its Harness name and apply a square pixel size and tint.
pub fn icon(name: &str, size: f32, color: Rgba) -> Svg {
    svg()
        .path(format!("icons/{name}.svg"))
        .flex_none()
        .size(px(size))
        .text_color(color)
}

/// Frame a compact icon or logo at the standard size used by list rows.
pub fn monogram(content: impl IntoElement, theme: Theme) -> Div {
    crate::panel(theme)
        .flex_none()
        .size(px(28.))
        .rounded(px(6.))
        .bg(theme.raised)
        .items_center()
        .justify_center()
        .child(content)
}

/// Rotate the loading mask at the desktop cadence while its stable ID is mounted.
pub fn spinner(id: impl Into<ElementId>, size: f32, color: Rgba) -> impl IntoElement {
    icon("loading", size, color).with_animation(
        id,
        Animation::new(SPINNER_PERIOD).repeat(),
        |glyph, progress| glyph.with_transformation(Transformation::rotate(percentage(progress))),
    )
}

#[derive(IntoElement)]
struct Mark;

impl RenderOnce for Mark {
    fn render(self, window: &mut Window, _: &mut App) -> impl IntoElement {
        svg()
            .absolute()
            .size_full()
            .path("icons/mark.svg")
            .text_color(Theme::from_appearance(window.appearance()).accent)
    }
}

/// Draw the two original wordmark layers at their shared aspect ratio.
pub fn wordmark(width: f32, color: Rgba) -> Div {
    div()
        .relative()
        .flex_none()
        .w(px(width))
        .h(px(width * 155. / 1615.))
        .child(Mark)
        .child(
            svg()
                .absolute()
                .size_full()
                .path("icons/wordmark.svg")
                .text_color(color),
        )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wordmark_layers_share_the_same_coordinates() {
        for key in ["icons/mark.svg", "icons/wordmark.svg"] {
            let asset = Icons.load(key).unwrap().unwrap();
            assert!(
                std::str::from_utf8(&asset)
                    .unwrap()
                    .contains(r#"viewBox="0 0 1615 155""#)
            );
        }
    }

    #[test]
    fn every_listed_icon_resolves_to_a_mask() {
        let paths = Icons.list("icons/").unwrap();
        assert!(paths.windows(2).all(|pair| pair[0] < pair[1]));
        for key in paths {
            let mask = Icons.load(&key).unwrap().unwrap();
            assert!(mask.starts_with(b"<svg "));
            assert!(mask.ends_with(b"</svg>"));
        }
        assert!(Icons.load("icons/loading.svg").unwrap().is_some());
        assert!(Icons.load("icons/wordmark.svg").unwrap().is_some());
        assert!(Icons.load("icons/unknown.svg").unwrap().is_none());
    }
}
