//! Restore placement before opening the window and save the last normal bounds on release.

use std::{cell::Cell, rc::Rc};

use gpui::{
    App, Bounds, Pixels, Size, TitlebarOptions, Window, WindowBounds, WindowHandle, WindowOptions,
    point, px, size,
};
use harness_platform::Preferences;
use harness_shell::{Layout, Shell};
use serde::{Deserialize, Serialize};

const INITIAL_SIZE: Size<Pixels> = size(px(1440.), px(900.));
const MIN_SIZE: Size<Pixels> = size(px(560.), px(480.));

/// Bring the minimized main window forward when the user selects the Dock icon.
pub(super) fn reopen(cx: &mut App) {
    if let Some(handle) = cx.windows().first() {
        let _ = handle.update(cx, |_, window, _| window.activate_window());
    }
}

/// Local window geometry and shell preferences, independent of the signed-in account.
#[derive(Default, Deserialize, PartialEq, Serialize)]
#[serde(default)]
pub(super) struct Placement {
    display: Option<String>,
    bounds: Option<Bounds<Pixels>>,
    layout: Layout,
}

impl Placement {
    /// Read local geometry before the UI event loop starts.
    pub(super) fn load() -> Self {
        match Preferences::layout().and_then(|prefs| prefs.read()) {
            Ok(value) => value.unwrap_or_default(),
            Err(error) => {
                eprintln!("Could not restore the window layout: {error}");
                Self::default()
            }
        }
    }

    /// Select the previous monitor when available. Keep the title bar on-screen after unplugging it.
    pub(super) fn options(&self, cx: &App) -> WindowOptions {
        let display = self
            .display
            .as_ref()
            .and_then(|uuid| {
                cx.displays()
                    .into_iter()
                    .find(|display| display.uuid().is_ok_and(|id| id.to_string() == *uuid))
            })
            .or_else(|| cx.primary_display());
        let bounds = display.as_ref().map_or_else(
            || Bounds::centered(None, INITIAL_SIZE, cx),
            |monitor| fit(self.bounds, monitor.bounds()),
        );
        WindowOptions {
            titlebar: Some(TitlebarOptions {
                title: Some("Harness".into()),
                appears_transparent: true,
                // GPUI takes the top edge of the buttons, centered within the 44px header.
                traffic_light_position: Some(point(px(16.), px(15.))),
            }),
            display_id: display.map(|monitor| monitor.id()),
            window_bounds: Some(WindowBounds::Windowed(bounds)),
            // The minimum must also hold during live resize, except on smaller screens.
            window_min_size: Some(MIN_SIZE.min(&bounds.size)),
            ..Default::default()
        }
    }

    /// Track movement in memory. The shell is released on close or application shutdown.
    pub(super) fn install(self, handle: WindowHandle<Shell>, cx: &mut App) {
        handle
            .update(cx, move |shell, window, cx| {
                shell.restore_layout(&self.layout);
                let capture = |window: &Window, cx: &App| {
                    (
                        window.window_bounds().get_bounds(),
                        window.display(cx).map(|display| display.id()),
                    )
                };
                let last = Rc::new(Cell::new(capture(window, cx)));
                let current = last.clone();
                cx.observe_window_bounds(window, move |_, window, cx| {
                    current.set(capture(window, cx));
                })
                .detach();
                cx.on_release(move |shell, cx| {
                    let (bounds, display) = last.get();
                    let snapshot = Self {
                        display: display
                            .and_then(|id| cx.find_display(id))
                            .and_then(|monitor| monitor.uuid().ok())
                            .map(|id| id.to_string()),
                        bounds: Some(bounds),
                        layout: shell.layout(),
                    };
                    if snapshot != self
                        && let Err(error) =
                            Preferences::layout().and_then(|prefs| prefs.write(&snapshot))
                    {
                        eprintln!("Could not save the window layout: {error}");
                    }
                })
                .detach();
            })
            .expect("main window is open");
    }
}

fn fit(saved: Option<Bounds<Pixels>>, screen: Bounds<Pixels>) -> Bounds<Pixels> {
    let Some(mut bounds) =
        saved.filter(|bounds| bounds.size.width > px(0.) && bounds.size.height > px(0.))
    else {
        return Bounds::centered_at(screen.center(), INITIAL_SIZE.min(&screen.size));
    };
    bounds.size = bounds.size.max(&MIN_SIZE).min(&screen.size);
    let last = point(
        screen.right() - bounds.size.width,
        screen.bottom() - bounds.size.height,
    );
    bounds.origin = bounds.origin.clamp(&screen.origin, &last);
    bounds
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserve_visible_geometry_and_clamp_removed_display_coordinates() {
        let screen = Bounds::new(point(px(-1280.), px(0.)), size(px(1280.), px(850.)));
        let normal = Bounds::new(point(px(-1000.), px(90.)), size(px(830.), px(600.)));
        assert_eq!(fit(Some(normal), screen), normal);
        let outside = Bounds::new(point(px(1800.), px(-50.)), size(px(1920.), px(1200.)));
        assert_eq!(fit(Some(outside), screen), screen);
        assert_eq!(fit(Some(Bounds::default()), screen), screen);
        let tiny = Bounds::new(point(px(0.), px(0.)), size(px(1.), px(1.)));
        assert_eq!(fit(Some(tiny), screen).size, MIN_SIZE);
        let small = Bounds::new(point(px(0.), px(0.)), size(px(500.), px(400.)));
        assert_eq!(fit(Some(normal), small), small);
    }
}
