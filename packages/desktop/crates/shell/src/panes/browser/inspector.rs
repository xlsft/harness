//! Chrome publishes the inspected page slot in the same units as the inspector viewport.
use super::{Browser, surface::Surface};
use gpui::{App, Bounds, Context, FocusHandle, Focusable, Keystroke, Window, point, size};
use serde_json::{Value, json};

pub(super) struct Inspector {
    pub tab: String,
    pub slot: Bounds<f32>,
    pub outer: gpui::Size<f32>,
    pub surface: Surface,
    pub focus: FocusHandle,
}

fn slot(dock: &Value) -> Option<(Bounds<f32>, gpui::Size<f32>)> {
    let axis = |offset: &str, length: &str, extent: &str| {
        let outer = dock[extent].as_u64()?;
        let start = dock[offset].as_u64()?;
        let span = dock[length].as_u64()?;
        if span == 0 || start.checked_add(span)? > outer {
            return None;
        }
        Some((
            start as f32 / outer as f32,
            span as f32 / outer as f32,
            outer as f32,
        ))
    };
    let (x, width, outer_width) = axis("x", "width", "outerWidth")?;
    let (y, height, outer_height) = axis("y", "height", "outerHeight")?;
    Some((
        Bounds {
            origin: point(x, y),
            size: size(width, height),
        },
        size(outer_width, outer_height),
    ))
}

fn shortcut(stroke: &Keystroke, composing: bool) -> bool {
    if composing {
        return false;
    }
    let m = stroke.modifiers;
    stroke.key == "f12"
        || stroke.key == "i"
            && (m.platform && m.alt && !m.control && !m.shift
                || m.control && m.shift && !m.platform && !m.alt)
}

impl Browser {
    pub(super) fn captures_inspector_shortcut(
        &self,
        stroke: &Keystroke,
        window: &Window,
        cx: &App,
    ) -> bool {
        // The address may retain marked text after focus has moved to Chrome.
        let address = self.address.read(cx);
        let composing = address.composing() && address.focus_handle(cx).is_focused(window);
        shortcut(stroke, composing) && self.can_inspect()
    }

    pub(super) fn can_inspect(&self) -> bool {
        self.supports_inspection() && self.confirmation.is_none()
    }

    fn supports_inspection(&self) -> bool {
        self.state.as_ref().is_some_and(|state| !state.real_chrome) && self.tab().is_some()
    }

    pub(super) fn inspect(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.can_inspect() {
            return;
        }
        // A shortcut bypasses menu activation. Dismiss that popup without stealing editor focus.
        if self
            .settings_focus
            .as_ref()
            .and_then(gpui::WeakFocusHandle::upgrade)
            .is_some_and(|focus| focus.is_focused(window))
        {
            self.focus_content(window, cx);
        }
        self.send(json!({"type":"devTools"}), cx);
    }

    fn focus_content(&self, window: &mut Window, cx: &App) {
        if self.blank() || self.surface.dimensions().is_none() {
            self.address.focus_handle(cx).focus(window);
        } else {
            self.focus.focus(window);
        }
    }

    pub(super) fn clear_surfaces(&mut self, mut window: Option<&mut Window>, cx: &mut App) {
        self.backlog.cancel();
        self.viewport.cancel();
        if let Some(mut inspector) = self.inspector.take() {
            inspector.surface.clear(window.as_deref_mut(), cx);
        }
        self.surface.clear(window, cx);
    }

    pub(super) fn dock(&mut self, dock: &Value, window: &mut Window, cx: &mut Context<Self>) {
        let next = dock["id"]
            .as_str()
            .filter(|id| !id.is_empty() && self.supports_inspection())
            .zip(slot(dock));
        if let Some((id, (bounds, outer))) = next
            && let Some(current) = &mut self.inspector
            && current.tab == id
        {
            current.slot = bounds;
            current.outer = outer;
            return;
        }
        if let Some(mut previous) = self.inspector.take() {
            self.backlog.remove_inspector(&previous.tab);
            if previous.focus.is_focused(window) && self.confirmation.is_none() {
                self.focus_content(window, cx);
            }
            previous.surface.clear(Some(window), cx);
        }
        self.inspector = next.map(|(id, (bounds, outer))| Inspector {
            outer,
            tab: id.to_owned(),
            slot: bounds,
            surface: Surface::default(),
            focus: cx.focus_handle().tab_stop(true),
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use gpui::Modifiers;

    #[test]
    fn splitter_slot_is_relative_and_invalid_measurements_are_rejected() {
        let mut dock =
            json!({"x":100,"y":0,"width":600,"height":300,"outerWidth":1000,"outerHeight":600});
        assert_eq!(
            slot(&dock).unwrap(),
            (
                Bounds {
                    origin: point(0.1, 0.),
                    size: size(0.6, 0.5)
                },
                size(1000., 600.)
            )
        );
        dock["outerHeight"] = 0.into();
        assert!(slot(&dock).is_none());
        dock["outerHeight"] = 600.into();
        dock["x"] = u64::MAX.into();
        assert!(slot(&dock).is_none());
    }

    #[test]
    fn inspection_shortcuts_cover_both_platforms_without_stealing_typing() {
        let mut key = Keystroke {
            key: "i".into(),
            key_char: None,
            modifiers: Modifiers::default(),
        };
        assert!(!shortcut(&key, false));
        key.modifiers = Modifiers {
            platform: true,
            alt: true,
            ..Default::default()
        };
        assert!(shortcut(&key, false));
        assert!(!shortcut(&key, true));
        key.modifiers = Modifiers {
            control: true,
            shift: true,
            ..Default::default()
        };
        assert!(shortcut(&key, false));
        assert!(!shortcut(&key, true));
        key.modifiers.alt = true;
        assert!(!shortcut(&key, false));
        key.key = "f12".into();
        assert!(shortcut(&key, false));
        assert!(!shortcut(&key, true));
    }
}
