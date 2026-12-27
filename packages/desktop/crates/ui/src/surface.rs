//! One focusable, GPU-backed stream surface with matching pointer coordinates.

use super::Theme;
use gpui::{
    App, Bounds, Div, ElementId, FocusHandle, ObjectFit, Pixels, Point, RenderImage, Stateful,
    Window, canvas, div, img, point, prelude::*, px,
};
use std::{cell::Cell, rc::Rc, sync::Arc};

/// The view owning a surface clears it when released to retire the last texture.
#[derive(Default)]
pub struct Surface {
    image: Option<Arc<RenderImage>>,
    bounds: Rc<Cell<Bounds<Pixels>>>,
}

impl Surface {
    /// Is a frame available for display and hit testing?
    pub fn ready(&self) -> bool {
        self.image.is_some()
    }

    /// Retire the previous texture before the next paint.
    pub fn replace(&mut self, image: Arc<RenderImage>, window: Option<&mut Window>, cx: &mut App) {
        self.clear(window, cx);
        self.image = Some(image);
    }

    /// Release the last texture, including the active window when called from a window update.
    pub fn clear(&mut self, window: Option<&mut Window>, cx: &mut App) {
        if let Some(previous) = self.image.take() {
            cx.drop_image(previous, window);
        }
    }

    /// Resolve relative coordinates within the actual image, excluding its letterbox.
    /// A drag begun inside the image may clamp a release that lands outside.
    pub fn fraction(&self, position: Point<Pixels>, clamp: bool) -> Option<Point<f32>> {
        self.image.as_ref()?;
        fraction(self.bounds.get(), position, clamp)
    }

    /// Paint the frame and share its measured bounds with the input adapter.
    pub fn stage(&self, id: impl Into<ElementId>, focus: &FocusHandle) -> Stateful<Div> {
        self.render_stage(id, focus, false)
    }

    /// Fill an externally sized viewport, projecting input onto the very same rectangle.
    pub fn fill_stage(&self, id: impl Into<ElementId>, focus: &FocusHandle) -> Stateful<Div> {
        self.render_stage(id, focus, true)
    }

    fn render_stage(
        &self,
        id: impl Into<ElementId>,
        focus: &FocusHandle,
        fill: bool,
    ) -> Stateful<Div> {
        let theme = Theme::current();
        let bounds = self.bounds.clone();
        div()
            .id(id)
            .size_full()
            .relative()
            .track_focus(focus)
            .when(!fill, |stage| {
                stage
                    .border_1()
                    .border_color(gpui::transparent_black())
                    .focus(|style| style.border_color(theme.accent))
            })
            .when_some(self.image.clone(), |stage, image| {
                let fit = || {
                    if fill {
                        ObjectFit::Fill
                    } else {
                        ObjectFit::Contain
                    }
                };
                let size = image.size(0);
                let projection = fit();
                let image_id = image.id;
                stage
                    .child(
                        img(image)
                            .debug_selector(move || format!("surface-image-{}", image_id.0))
                            .object_fit(fit())
                            .size_full(),
                    )
                    .child(
                        canvas(
                            move |area, _, _| bounds.set(projection.get_bounds(area, size)),
                            |_, _, _, _| {},
                        )
                        .absolute()
                        .top_0()
                        .left_0()
                        .size_full(),
                    )
            })
    }
}

fn fraction(bounds: Bounds<Pixels>, position: Point<Pixels>, clamp: bool) -> Option<Point<f32>> {
    if bounds.size.width <= px(0.)
        || bounds.size.height <= px(0.)
        || (!clamp && !bounds.contains(&position))
    {
        return None;
    }
    Some(point(
        ((position.x - bounds.origin.x) / bounds.size.width).clamp(0., 1.),
        ((position.y - bounds.origin.y) / bounds.size.height).clamp(0., 1.),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use gpui::{DevicePixels, size};

    #[test]
    fn letterboxing_and_clamped_drag_release_use_the_same_surface() {
        let bounds = ObjectFit::Contain.get_bounds(
            Bounds {
                origin: point(px(10.), px(20.)),
                size: size(px(400.), px(400.)),
            },
            size(DevicePixels(800), DevicePixels(400)),
        );
        assert_eq!(
            fraction(bounds, point(px(210.), px(220.)), false),
            Some(point(0.5, 0.5))
        );
        assert_eq!(fraction(bounds, point(px(210.), px(50.)), false), None);
        assert_eq!(
            fraction(bounds, point(px(480.), px(50.)), true),
            Some(point(1., 0.))
        );
        assert_eq!(fraction(Bounds::default(), Point::default(), true), None);
    }
}
