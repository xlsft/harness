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

    fn glyph(&self, color: Rgba) -> Svg {
        svg()
            .absolute()
            .size_full()
            .path(self.path)
            .text_color(color)
    }

    fn draw(&self, elapsed: f32, scale: f32, accent: Rgba) -> Svg {
        let opacity = entrance((elapsed - self.entrance) / ENTRANCE_MS);
        let distance = scale * (1. - opacity);
        let color = accent.blend(Rgba {
            a: self.highlight(elapsed),
            ..rgb(0xffffff)
        });
        self.glyph(Rgba {
            a: color.a * opacity,
            ..color
        })
        .with_transformation(Transformation::translate(point(
            px(self.offset.0 * distance),
            px(self.offset.1 * distance),
        )))
    }
}

fn entrance(time: f32) -> f32 {
    crate::motion::bezier(time, (0.2, 0.8), (0.2, 1.))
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
    label_row(loading_mark(id, LoaderSize::Inline), label.into())
}

/// Use the small status icon next to compact form copy.
pub fn compact_loading_row(id: impl Into<ElementId>, label: impl Into<gpui::SharedString>) -> Div {
    label_row(loading_icon(id, 13.), label.into())
        .gap_2()
        .text_size(px(12.))
}

fn label_row(indicator: Div, label: gpui::SharedString) -> Div {
    crate::row()
        .min_w_0()
        .gap(px(9.))
        .text_size(px(12.5))
        .text_color(Theme::current().muted)
        .child(indicator)
        .child(div().min_w_0().truncate().child(label))
}

/// Keep the caller's square icon slot while centering the brand at its natural aspect ratio.
pub(crate) fn loading_icon(id: impl Into<ElementId>, size: f32) -> Div {
    crate::row()
        .flex_none()
        .size(px(size))
        .justify_center()
        .child(mark_at_width(id, size))
}

/// Animate the three paths on one timeline, looping only the highlight.
pub fn loading_mark(id: impl Into<ElementId>, size: LoaderSize) -> Div {
    mark_at_width(id, size.width())
}

fn mark_at_width(id: impl Into<ElementId>, width: f32) -> Div {
    div()
        .relative()
        .flex_none()
        .overflow_hidden()
        .w(px(width))
        .h(px((width * 155. / 232.).round()))
        .child(Mark {
            id: id.into(),
            width,
        })
}

#[derive(IntoElement)]
struct Mark {
    id: ElementId,
    width: f32,
}

impl RenderOnce for Mark {
    fn render(self, _: &mut gpui::Window, cx: &mut gpui::App) -> impl IntoElement {
        let Self { id, width } = self;
        let accent = Theme::current().accent;
        let frame = div().relative().size_full();
        if !crate::motion::allowed(cx) {
            return frame
                .debug_selector(|| "static-loader".into())
                .children(LAYERS.iter().map(|layer| layer.glyph(accent)));
        }
        frame.child(div().relative().size_full().with_animations(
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
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn progress_preserves_its_controls_icon_slot() {
        for size in [12., 13., 14., 15., 18.] {
            let mut view = loading_icon("progress", size);
            assert_eq!(view.style().size.width, Some(px(size).into()));
            assert_eq!(view.style().size.height, Some(px(size).into()));
        }
    }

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

    #[gpui::test]
    fn reduced_motion_skips_the_animation_and_keeps_the_pane_size(cx: &mut gpui::TestAppContext) {
        struct Example;
        impl Render for Example {
            fn render(
                &mut self,
                _: &mut gpui::Window,
                _: &mut gpui::Context<Self>,
            ) -> impl IntoElement {
                div().child(loading_mark("test", LoaderSize::Pane))
            }
        }
        cx.update(|cx| crate::motion::install(|| true, cx));
        let (_, cx) = cx.add_window_view(|_, _| Example);
        cx.run_until_parked();
        let bounds = cx.debug_bounds("static-loader").unwrap();
        assert_eq!(bounds.size, gpui::size(px(28.), px(19.)));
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
