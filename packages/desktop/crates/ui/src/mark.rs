//! The animated Harness mark from the shared brand SVG.

use crate::Theme;
use gpui::{
    Animation, AnimationExt as _, Div, ElementId, Rgba, Svg, Transformation, div, point,
    prelude::*, px, rgb, svg,
};
use std::time::Duration;

const ENTRANCE_MS: f32 = 550.;
const RAIL_MS: u64 = 1200;
const LAST_RAIL_START_MS: u64 = 1400;

struct Layer {
    path: &'static str,
    offset: (f32, f32),
    entrance: f32,
    rail: f32,
}

// Preserve SVG paint order, independent of the entrance order.
const LAYERS: [Layer; 3] = [
    Layer {
        path: "icons/mark-a.svg",
        offset: (-22., 0.),
        entrance: 0.,
        rail: 1000.,
    },
    Layer {
        path: "icons/mark-b.svg",
        offset: (22., 0.),
        entrance: 350.,
        rail: LAST_RAIL_START_MS as f32,
    },
    Layer {
        path: "icons/mark-t.svg",
        offset: (15.5, -15.5),
        entrance: 180.,
        rail: 1200.,
    },
];

impl Layer {
    fn highlight(&self, elapsed: f32) -> f32 {
        let phase = (elapsed - self.rail).max(0.) % RAIL_MS as f32 / RAIL_MS as f32;
        0.45 * (phase / 0.15).min((0.45 - phase) / 0.30).max(0.)
    }

    fn draw(&self, elapsed: f32, scale: f32, accent: Rgba) -> Svg {
        let opacity = entrance((elapsed - self.entrance) / ENTRANCE_MS);
        let distance = scale * (1. - opacity);
        let color = accent.blend(Rgba {
            a: self.highlight(elapsed),
            ..rgb(0xffffff)
        });
        svg()
            .absolute()
            .size_full()
            .path(self.path)
            .text_color(Rgba {
                a: color.a * opacity,
                ..color
            })
            .with_transformation(Transformation::translate(point(
                px(self.offset.0 * distance),
                px(self.offset.1 * distance),
            )))
    }
}

// Invert the time coordinate of CSS cubic-bezier(.2, .8, .2, 1).
fn entrance(time: f32) -> f32 {
    if time <= 0. || time >= 1. {
        return time.clamp(0., 1.);
    }
    let (mut low, mut high) = (0., 1.);
    for _ in 0..24 {
        let t = (low + high) * 0.5;
        if 0.6 * t * (1. - t) + t * t * t < time {
            low = t;
        } else {
            high = t;
        }
    }
    let t = (low + high) * 0.5;
    2.4 * t * (1. - t) * (1. - t) + 3. * t * t * (1. - t) + t * t * t
}

/// Harness mark sizes for the available layout slots.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LoaderSize {
    /// Compact indicators inside a history row or file tree.
    Compact,
    /// Status text, toolbar actions and transcript steps.
    Inline,
    /// A pane waiting for its initial content.
    Pane,
    /// Application startup or a full-window transition.
    Fullscreen,
}

impl LoaderSize {
    fn width(self) -> f32 {
        match self {
            Self::Compact => 12.,
            Self::Inline => 18.,
            Self::Pane => 28.,
            Self::Fullscreen => 72.,
        }
    }
}

/// Pair the inline mark with a localized description of the pending work.
pub fn loading_row(id: impl Into<ElementId>, label: impl Into<gpui::SharedString>) -> Div {
    let label = label.into();
    crate::row()
        .min_w_0()
        .gap(px(9.))
        .text_size(px(12.5))
        .text_color(Theme::current().muted)
        .child(loading_mark(id, LoaderSize::Inline))
        .child(div().min_w_0().truncate().child(label))
}

/// Animate the three paths on one timeline, looping only the highlight.
pub fn loading_mark(id: impl Into<ElementId>, size: LoaderSize) -> Div {
    let width = size.width();
    let accent = Theme::current().accent;
    div()
        .flex_none()
        .overflow_hidden()
        .w(px(width))
        .h(px((width * 155. / 232.).round()))
        .child(div().relative().size_full().with_animations(
            id,
            vec![
                Animation::new(Duration::from_millis(LAST_RAIL_START_MS)),
                Animation::new(Duration::from_millis(RAIL_MS)).repeat(),
            ],
            move |view, stage, phase| {
                let elapsed = if stage == 0 {
                    LAST_RAIL_START_MS as f32 * phase
                } else {
                    LAST_RAIL_START_MS as f32 + RAIL_MS as f32 * phase
                };
                view.children(
                    LAYERS
                        .iter()
                        .map(|layer| layer.draw(elapsed, width / 232., accent)),
                )
            },
        ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_loader_slots_preserve_the_mark_aspect_ratio() {
        for (size, width, height) in [
            (LoaderSize::Compact, 12., 8.),
            (LoaderSize::Inline, 18., 12.),
            (LoaderSize::Pane, 28., 19.),
            (LoaderSize::Fullscreen, 72., 48.),
        ] {
            let mut view = loading_mark("test-mark", size);
            assert_eq!(view.style().size.width, Some(px(width).into()));
            assert_eq!(view.style().size.height, Some(px(height).into()));
        }
    }

    #[test]
    fn entrance_follows_the_css_curve() {
        // The Bezier parameter 0.5 maps to x=0.275 and y=0.8.
        assert!((entrance(0.275) - 0.8).abs() < 1e-6);
        assert_eq!(entrance(-0.1), 0.);
        assert_eq!(entrance(1.), 1.);
    }

    #[test]
    fn each_highlight_peaks_at_fifteen_percent_and_ends_at_forty_five() {
        for layer in LAYERS {
            assert_eq!(layer.highlight(layer.rail - 1.), 0.);
            for start in [layer.rail, layer.rail + 1200.] {
                assert!((layer.highlight(start + 180.) - 0.45).abs() < 1e-6);
                assert_eq!(layer.highlight(start + 540.), 0.);
            }
        }
    }
}
