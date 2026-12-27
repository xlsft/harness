use crate::{Theme, masks::MASKS};
use gpui::{
    App, AssetSource, Div, ElementId, Rgba, SharedString, Svg, Window, div, prelude::*, px, svg,
};
use std::borrow::Cow;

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
pub fn monogram(content: impl IntoElement) -> Div {
    let theme = Theme::current();

    crate::panel()
        .flex_none()
        .size(px(28.))
        .rounded(px(6.))
        .bg(theme.raised)
        .items_center()
        .justify_center()
        .child(content)
}

/// Resolve the pending state of a dynamic control to the animated Harness mark.
pub fn status_icon(
    id: impl Into<ElementId>,
    name: &str,
    size: f32,
    color: Rgba,
) -> gpui::AnyElement {
    status_icon_with(id, name, size, color, |glyph| glyph.into_any_element())
}

pub(crate) fn status_icon_with(
    id: impl Into<ElementId>,
    name: &str,
    size: f32,
    color: Rgba,
    decorate: impl FnOnce(Svg) -> gpui::AnyElement,
) -> gpui::AnyElement {
    if name == "loading" {
        let slot = if size <= 12. {
            crate::LoaderSize::Compact
        } else {
            crate::LoaderSize::Inline
        };
        crate::loading_mark(id, slot).into_any_element()
    } else {
        decorate(icon(name, size, color))
    }
}

#[derive(IntoElement)]
struct Mark;

impl RenderOnce for Mark {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        svg()
            .absolute()
            .size_full()
            .path("icons/mark.svg")
            .text_color(Theme::current().accent)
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
