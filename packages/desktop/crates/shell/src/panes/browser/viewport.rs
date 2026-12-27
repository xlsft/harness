//! Fit Chrome to the measured page area after a splitter drag settles.
use super::Browser;
use gpui::{Context, Div, Pixels, Size, Task, canvas, prelude::*};
use harness_wire::harness::agent::v1::{BrowserViewport, browser_viewport::Preset};
use serde_json::json;
use std::time::Duration;

mod transition;
pub(super) use transition::Projection;

const FIT_DELAY: Duration = Duration::from_millis(90);
const MIN_WIDTH: u32 = 320;
const MIN_HEIGHT: u32 = 240;
// PresetViewportScale rejects larger CSS dimensions, including on reopen.
const MAX_EXTENT: u32 = 4000;
const MAX_SCALE: f32 = 3.;

#[derive(Default)]
pub(super) struct Viewport {
    measured: Option<BrowserViewport>,
    resize: Option<Task<()>>,
    fixed: Option<Preset>,
    refitted: bool,
}

// The inspector and page share one top-aligned CSS viewport. Only Fit follows
// a live splitter immediately, before Chrome delivers its resized frame.
pub(super) fn drawn(
    mut area: gpui::Bounds<Pixels>,
    image: Size<f32>,
    custom: bool,
) -> gpui::Bounds<Pixels> {
    let width = f32::from(area.size.width);
    let height = f32::from(area.size.height);
    if image.width <= 0.
        || image.height <= 0.
        || (custom && width >= MIN_WIDTH as f32 && height >= MIN_HEIGHT as f32)
    {
        return area;
    }
    let scale = 1_f32.min(width / image.width).min(height / image.height);
    area.origin.x += gpui::px((width - image.width * scale) / 2.);
    area.size = image.map(|extent| gpui::px(extent * scale));
    area
}

fn fit(size: Size<Pixels>, scale: f32) -> BrowserViewport {
    BrowserViewport {
        preset: Preset::Custom as i32,
        width: (f32::from(size.width).round() as u32).clamp(MIN_WIDTH, MAX_EXTENT),
        height: (f32::from(size.height).round() as u32).clamp(MIN_HEIGHT, MAX_EXTENT),
        device_scale_factor: scale.clamp(1., MAX_SCALE).into(),
        ..Default::default()
    }
}

impl Viewport {
    pub(super) fn cancel(&mut self) {
        self.resize = None;
        self.refitted = false;
    }

    pub(super) fn reset(&mut self) {
        self.cancel();
        self.measured = None;
    }

    pub(super) fn opening(&self) -> Option<BrowserViewport> {
        match self.fixed {
            Some(preset) => Some(BrowserViewport {
                preset: preset as i32,
                ..Default::default()
            }),
            None => self.measured,
        }
    }

    // A newly attached tab can retain its launch dimensions. Allow a single
    // correction until a matching frame arrives or the requested size changes.
    fn correction(&mut self, css: Size<f32>) -> Option<BrowserViewport> {
        if self.fixed.is_some() || self.resize.is_some() {
            return None;
        }
        let target = self.measured?;
        if css.width == target.width as f32 && css.height == target.height as f32 {
            self.refitted = false;
            return None;
        }
        if self.refitted {
            return None;
        }
        self.refitted = true;
        Some(target)
    }

    pub(super) fn preset(&self) -> Preset {
        self.fixed.unwrap_or(Preset::Custom)
    }
}

impl Browser {
    pub(super) fn pick_viewport(&mut self, preset: Preset, cx: &mut Context<Self>) {
        if self.busy() || self.state.as_ref().is_none_or(|state| state.real_chrome) {
            return;
        }
        let name = match preset {
            Preset::Mobile => "mobile",
            Preset::Tablet => "tablet",
            Preset::Desktop => "desktop",
            Preset::Custom => "custom",
            Preset::Unspecified => return,
        };
        if preset != Preset::Custom && !self.send(json!({"type":"viewport","preset":name}), cx) {
            return;
        }
        // Keep the current preset until the outbound queue accepts the explicit Fit.
        if preset == Preset::Custom
            && let Some(target) = self.viewport.measured
            && !self.send_fit(target, cx)
        {
            return;
        }
        self.viewport.cancel();
        self.viewport.fixed = (preset != Preset::Custom).then_some(preset);
        cx.notify();
    }

    pub(super) fn viewport(&self, page: Div, cx: &Context<Self>) -> Div {
        if self.state.as_ref().is_none_or(|state| state.real_chrome) {
            return page;
        }
        let pane = cx.weak_entity();
        let last = self.viewport.measured;
        page.relative().child(
            canvas(
                move |bounds, window, cx| {
                    if bounds.size.width <= gpui::px(0.) || bounds.size.height <= gpui::px(0.) {
                        return;
                    }
                    let target = fit(bounds.size, window.scale_factor());
                    if last == Some(target) {
                        return;
                    }
                    cx.defer(move |cx| {
                        let _ = pane.update(cx, |pane, cx| pane.schedule_fit(target, cx));
                    });
                },
                |_, _, _, _| {},
            )
            .absolute()
            .size_full(),
        )
    }

    fn schedule_fit(&mut self, target: BrowserViewport, cx: &mut Context<Self>) {
        if self.viewport.measured == Some(target)
            || self.state.as_ref().is_none_or(|state| state.real_chrome)
            || self.busy()
        {
            return;
        }
        self.viewport.cancel();
        let previous = self.viewport.measured.replace(target);
        // Track the stage while emulating a device, but leave its CSS dimensions alone.
        if self.viewport.fixed.is_some() {
            return;
        }
        if previous.is_some_and(|last| last.device_scale_factor != target.device_scale_factor) {
            self.send_fit(target, cx);
            return;
        }
        let delay = cx.background_executor().timer(FIT_DELAY);
        self.viewport.resize = Some(cx.spawn(async move |pane, cx| {
            delay.await;
            let _ = pane.update(cx, |pane, cx| {
                pane.viewport.resize = None;
                if pane.state.as_ref().is_some_and(|state| !state.real_chrome) {
                    pane.send_fit(target, cx);
                }
            });
        }));
    }

    fn send_fit(&mut self, target: BrowserViewport, cx: &mut Context<Self>) -> bool {
        let sent = self.send(
            json!({"type":"viewport","preset":"custom","width":target.width,
                   "height":target.height,"scale":target.device_scale_factor}),
            cx,
        );
        if !sent && self.viewport.fixed.is_none() {
            self.viewport.measured = None;
            // A repeated queue failure need not change the notice. Invalidate the
            // visible canvas so its next measurement retries through FIT_DELAY.
            if self.local()
                && !self.busy()
                && self.switching.is_none()
                && self.input.as_ref().is_some_and(|input| !input.is_closed())
            {
                cx.notify();
            }
        }
        sent
    }

    pub(super) fn check_frame(&mut self, tab: &str, css: Size<f32>, cx: &mut Context<Self>) {
        if self.inspector.is_some()
            || self.busy()
            || self.state.as_ref().is_none_or(|state| state.real_chrome)
            || self.tab().is_none_or(|active| active.tab_id != tab)
        {
            return;
        }
        if let Some(target) = self.viewport.correction(css) {
            self.send_fit(target, cx);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use gpui::{px, size};

    #[test]
    fn opening_preserves_presets_and_only_uses_known_custom_sizes() {
        let mut viewport = Viewport::default();
        assert_eq!(viewport.opening(), None);
        let target = fit(size(px(900.), px(600.)), 2.);
        viewport.measured = Some(target);
        viewport.cancel();
        assert_eq!(viewport.opening(), Some(target));
        viewport.fixed = Some(Preset::Mobile);
        let mobile = viewport.opening().unwrap();
        assert_eq!(mobile.preset(), Preset::Mobile);
        assert_eq!((mobile.width, mobile.height), (0, 0));
        assert_eq!(viewport.correction(size(100., 200.)), None);
    }

    #[test]
    fn mismatch_retries_once_after_resize_then_waits_for_convergence_or_tab_change() {
        let target = fit(size(px(900.), px(600.)), 2.);
        let mut viewport = Viewport {
            measured: Some(target),
            resize: Some(Task::ready(())),
            ..Default::default()
        };
        let stale = size(800., 600.);
        assert_eq!(viewport.correction(stale), None);
        viewport.resize = None;
        assert_eq!(viewport.correction(stale), Some(target));
        assert_eq!(viewport.correction(stale), None);
        assert_eq!(viewport.correction(size(900., 600.)), None);
        assert_eq!(viewport.correction(stale), Some(target));
        viewport.reset();
        assert_eq!(viewport.correction(stale), None);
        viewport.measured = Some(target);
        assert_eq!(viewport.correction(stale), Some(target));
    }

    #[test]
    fn dock_fits_once_at_the_top_center_without_upscaling() {
        let area = gpui::Bounds {
            origin: gpui::point(px(20.), px(30.)),
            size: size(px(800.), px(600.)),
        };
        let portrait = size(400., 800.);
        let mobile = drawn(area, portrait, false);
        assert_eq!(mobile.origin, gpui::point(px(270.), px(30.)));
        assert_eq!(mobile.size, size(px(300.), px(600.)));
        assert_eq!(drawn(area, portrait, true), area);
        let small = drawn(area, size(200., 200.), false);
        assert_eq!(small.origin, gpui::point(px(320.), px(30.)));
        assert_eq!(small.size, size(px(200.), px(200.)));
        assert_eq!(drawn(small, portrait, true).size, size(px(100.), px(200.)));
    }

    #[test]
    fn oversized_fit_and_reopen_stay_within_the_browser_css_limit() {
        let large = fit(size(px(5120.), px(2160.)), 2.);
        assert_eq!((large.width, large.height), (4000, 2160));
        assert_eq!(large.device_scale_factor, 2.);
        let portrait = fit(size(px(2160.), px(4320.)), 2.);
        assert_eq!((portrait.width, portrait.height), (2160, 4000));
        let viewport = Viewport {
            measured: Some(large),
            ..Default::default()
        };
        assert_eq!(viewport.opening(), Some(large));
    }

    #[test]
    fn fit_rounds_logical_dimensions_and_bounds_scale_like_tauri() {
        let small = fit(size(px(99.), px(101.)), 0.5);
        assert_eq!(
            (small.width, small.height, small.device_scale_factor),
            (320, 240, 1.)
        );
        let wide = fit(size(px(671.8), px(511.2)), 4.);
        assert_eq!(
            (wide.width, wide.height, wide.device_scale_factor),
            (672, 511, 3.)
        );
        assert_eq!(wide.preset(), Preset::Custom);
    }
}
