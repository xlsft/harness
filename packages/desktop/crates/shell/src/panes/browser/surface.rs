//! Frame painting and input mapping share one browser viewport.

use super::Browser;
use gpui::{
    App, Context, CursorStyle, Div, Keystroke, Modifiers, MouseButton, Pixels, Point, Size, Window,
    div, prelude::*, px,
};
use serde_json::{Value, json};
use std::{
    cell::Cell,
    collections::BTreeMap,
    rc::{Rc, Weak},
};

pub(super) mod stream;

#[cfg(test)]
#[path = "test/fixtures/packet.rs"]
pub(super) mod fixtures;

// Give pixel-only updates a view identity distinct from the browser controls.
pub(super) struct Stage(pub(super) gpui::WeakEntity<Browser>);

impl Render for Stage {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        self.0
            .update(cx, |browser, cx| browser.viewport(browser.stage(cx), cx))
            .unwrap_or_else(|_| div())
    }
}

type Motion = Cell<Option<gpui::MouseMoveEvent>>;

// Keep the last remote coordinates, even after the local stage is unmounted.
struct Capture {
    button: MouseButton,
    release: Value,
}

#[derive(Default)]
pub(super) struct Surface {
    frame: harness_ui::Surface,
    projection: super::viewport::Projection,
    cursor: CursorStyle,
    css: Size<f32>,
    capture: Option<Capture>,
    held: BTreeMap<String, Keystroke>,
    blur: Option<gpui::Subscription>,
    motion: Rc<Motion>,
    decoder: Option<stream::Decoder>,
    #[cfg(test)]
    pub(super) probe: Option<stream::Probe>,
}

impl Surface {
    pub(super) fn has_held_input(&self) -> bool {
        self.capture.is_some() || !self.held.is_empty()
    }

    pub(super) fn dimensions(&self) -> Option<Size<f32>> {
        self.frame.ready().then_some(self.css)
    }

    #[cfg(test)]
    pub(super) fn cursor_style(&self) -> CursorStyle {
        self.cursor
    }

    pub(super) fn clear(&mut self, window: Option<&mut Window>, cx: &mut App) {
        self.reset_cursor();
        self.decoder = None;
        self.frame.clear(window, cx);
        self.projection = Default::default();
        self.capture = None;
        self.held.clear();
        self.blur = None;
        self.motion = Rc::default();
    }

    fn queue_move(&self, event: &gpui::MouseMoveEvent) -> Option<Weak<Motion>> {
        self.motion.set(Some(event.clone()));
        // The scheduled frame owns the only weak handle. A synchronous drag
        // flush takes the event, but the callback still owns this frame.
        (Rc::weak_count(&self.motion) == 0).then(|| Rc::downgrade(&self.motion))
    }

    fn pressed(&self) -> Option<MouseButton> {
        self.capture.as_ref().map(|capture| capture.button)
    }

    fn take_move(&mut self) -> Option<Value> {
        let event = self.motion.take()?;
        let mut message = self.pointer(event.position, event.modifiers, "move")?;
        if let Some(capture) = &mut self.capture {
            for key in ["x", "y", "modifiers"] {
                capture.release[key] = message[key].clone();
            }
            message["button"] = capture.release["button"].clone();
        } else {
            message["button"] = "none".into();
        }
        Some(message)
    }

    pub(super) fn reset_cursor(&mut self) {
        self.cursor = CursorStyle::Arrow;
    }

    fn set_cursor(&mut self, keyword: &str) -> bool {
        // Reject compound CSS values, including image URLs from a remote page.
        if keyword.is_empty() || !keyword.bytes().all(|b| b.is_ascii_lowercase() || b == b'-') {
            return false;
        }
        let next = match keyword {
            "pointer" => CursorStyle::PointingHand,
            "text" => CursorStyle::IBeam,
            "vertical-text" => CursorStyle::IBeamCursorForVerticalLayout,
            "crosshair" | "cell" => CursorStyle::Crosshair,
            "grab" => CursorStyle::OpenHand,
            "grabbing" => CursorStyle::ClosedHand,
            "w-resize" => CursorStyle::ResizeLeft,
            "e-resize" => CursorStyle::ResizeRight,
            "n-resize" => CursorStyle::ResizeUp,
            "s-resize" => CursorStyle::ResizeDown,
            "ew-resize" => CursorStyle::ResizeLeftRight,
            "ns-resize" => CursorStyle::ResizeUpDown,
            "nw-resize" | "se-resize" | "nwse-resize" => CursorStyle::ResizeUpLeftDownRight,
            "ne-resize" | "sw-resize" | "nesw-resize" => CursorStyle::ResizeUpRightDownLeft,
            "col-resize" => CursorStyle::ResizeColumn,
            "row-resize" => CursorStyle::ResizeRow,
            "not-allowed" | "no-drop" => CursorStyle::OperationNotAllowed,
            "alias" => CursorStyle::DragLink,
            "copy" => CursorStyle::DragCopy,
            "context-menu" => CursorStyle::ContextualMenu,
            "none" => CursorStyle::None,
            _ => CursorStyle::Arrow,
        };
        std::mem::replace(&mut self.cursor, next) != next
    }

    fn pointer(&self, position: Point<Pixels>, modifiers: Modifiers, event: &str) -> Option<Value> {
        let position = self.frame.fraction(position, self.capture.is_some())?;
        let x = position.x * self.css.width;
        let y = position.y * self.css.height;
        Some(json!({"type":"mouse","event":event,"x":x,"y":y,"modifiers":mask(modifiers)}))
    }
}

fn mask(modifiers: Modifiers) -> u8 {
    u8::from(modifiers.alt)
        | (u8::from(modifiers.control) << 1)
        | (u8::from(modifiers.platform) << 2)
        | (u8::from(modifiers.shift) << 3)
}

fn paste(stroke: &Keystroke) -> bool {
    let modifiers = stroke.modifiers;
    stroke.key == "v"
        && (modifiers.platform || (!cfg!(target_os = "macos") && modifiers.control))
        && !modifiers.alt
        && !modifiers.shift
}

// GPUI folds Shift into a punctuation key on macOS. Keep the text produced by
// the active layout and recover the physical key independently for CDP.
fn symbol(key: &str) -> Option<(&'static str, u8, bool)> {
    let (physical, code, shifted) = match key {
        "-" | "_" => ("Minus", 189, "_"),
        "=" | "+" => ("Equal", 187, "+"),
        "," | "<" => ("Comma", 188, "<"),
        "." | ">" => ("Period", 190, ">"),
        "/" | "?" => ("Slash", 191, "?"),
        ";" | ":" => ("Semicolon", 186, ":"),
        "'" | "\"" => ("Quote", 222, "\""),
        "[" | "{" => ("BracketLeft", 219, "{"),
        "]" | "}" => ("BracketRight", 221, "}"),
        "\\" | "|" => ("Backslash", 220, "|"),
        "`" | "~" => ("Backquote", 192, "~"),
        _ => return None,
    };
    Some((physical, code, key == shifted))
}

fn key_event(stroke: &Keystroke, event: &str) -> Option<Value> {
    // System shortcuts stay with the host. Paste sends the actual clipboard once.
    if stroke.modifiers.platform || paste(stroke) {
        return None;
    }
    let text = stroke
        .key_char
        .as_deref()
        .filter(|text| text.chars().count() == 1 && !text.contains(char::is_control))
        .unwrap_or_default();
    let mut modifiers = stroke.modifiers;
    let raw = stroke.key.as_str();
    let printed = if text.is_empty() { raw } else { text };
    let function;
    let (key, physical, code) = if let Some((physical, code, shifted)) = symbol(raw) {
        modifiers.shift |= shifted;
        (printed, physical.to_owned(), code)
    } else if let Some(number) = raw
        .strip_prefix('f')
        .and_then(|value| value.parse::<u8>().ok())
        .filter(|n| (1..=24).contains(n))
    {
        function = raw.to_ascii_uppercase();
        (function.as_str(), function.clone(), 111 + number)
    } else if raw.len() == 1 && raw.as_bytes()[0].is_ascii_alphabetic() {
        let code = raw.as_bytes()[0].to_ascii_uppercase();
        (printed, format!("Key{}", char::from(code)), code)
    } else if raw.len() == 1
        && let Some(index) = "0123456789)!@#$%^&*(".find(raw)
    {
        modifiers.shift |= index >= 10;
        let digit = index % 10;
        (printed, format!("Digit{digit}"), b'0' + digit as u8)
    } else {
        let (key, code) = match raw {
            "backspace" => ("Backspace", 8),
            "tab" => ("Tab", 9),
            "enter" => ("Enter", 13),
            "escape" => ("Escape", 27),
            "space" => (" ", 32),
            "pageup" => ("PageUp", 33),
            "pagedown" => ("PageDown", 34),
            "end" => ("End", 35),
            "home" => ("Home", 36),
            "left" => ("ArrowLeft", 37),
            "up" => ("ArrowUp", 38),
            "right" => ("ArrowRight", 39),
            "down" => ("ArrowDown", 40),
            "insert" => ("Insert", 45),
            "delete" => ("Delete", 46),
            _ => (printed, 0),
        };
        let physical = if code == 32 { "Space" } else { key };
        (key, physical.to_owned(), code)
    };
    let mut message = json!({"type":"key","event":event,"key":key,"code":physical,"keyCode":code,"modifiers":mask(modifiers)});
    if event == "down" && key.chars().count() == 1 {
        message["text"] = key.into();
    }
    Some(message)
}

#[derive(Clone, Copy)]
enum Layer {
    Page,
    Inspector,
}

impl Layer {
    fn surface(self, browser: &Browser) -> Option<&Surface> {
        match self {
            Self::Page => Some(&browser.surface),
            Self::Inspector => Some(&browser.inspector.as_ref()?.surface),
        }
    }

    fn surface_mut(self, browser: &mut Browser) -> Option<&mut Surface> {
        match self {
            Self::Page => Some(&mut browser.surface),
            Self::Inspector => Some(&mut browser.inspector.as_mut()?.surface),
        }
    }

    fn schedule_move(
        self,
        this: &Browser,
        event: &gpui::MouseMoveEvent,
        window: &Window,
        cx: &Context<Browser>,
    ) {
        let Some(motion) = self
            .surface(this)
            .and_then(|surface| surface.queue_move(event))
        else {
            return;
        };
        let pane = cx.weak_entity();
        window.on_next_frame(move |window, cx| {
            if motion.upgrade().is_some() {
                let _ = pane.update(cx, |pane, cx| self.finish_move(pane, window, cx));
            }
        });
    }

    fn finish_move(self, browser: &mut Browser, window: &Window, cx: &mut Context<Browser>) {
        // A background panel retains its entity and the last painted bounds.
        if Self::visible(browser, window, cx) {
            self.flush_move(browser, cx);
        } else {
            browser.hide_input(cx);
        }
    }

    fn visible(browser: &Browser, window: &Window, cx: &Context<Browser>) -> bool {
        window.is_window_active() && browser.host_visibility(window, cx) == Some(true)
    }

    fn cancel_capture(self, browser: &mut Browser, cx: &mut Context<Browser>) {
        let Some(surface) = self.surface_mut(browser) else {
            return;
        };
        // A move waiting for the next paint must not follow the release.
        surface.motion.take();
        if let Some(capture) = surface.capture.take() {
            self.dispatch(browser, capture.release, cx);
        }
    }

    fn release_keys(self, browser: &mut Browser, cx: &mut Context<Browser>) {
        if let Some(surface) = self.surface_mut(browser) {
            for stroke in std::mem::take(&mut surface.held).into_values() {
                if let Some(up) = key_event(&stroke, "up") {
                    self.dispatch(browser, up, cx);
                }
            }
        }
    }

    fn flush_move(self, browser: &mut Browser, cx: &mut Context<Browser>) {
        if let Some(message) = self.surface_mut(browser).and_then(Surface::take_move) {
            self.dispatch(browser, message, cx);
        }
    }

    fn send(self, browser: &mut Browser, command: Value, cx: &mut Context<Browser>) -> bool {
        // A pending drag must reach Chrome before its button release.
        self.flush_move(browser, cx);
        self.dispatch(browser, command, cx)
    }

    fn dispatch(
        self,
        browser: &mut Browser,
        mut command: Value,
        cx: &mut Context<Browser>,
    ) -> bool {
        if matches!(self, Self::Inspector) {
            let Some(tools) = &browser.inspector else {
                return false;
            };
            command["tab"] = tools.tab.clone().into();
        }
        browser.send(command, cx)
    }

    fn click(
        self,
        browser: &mut Browser,
        mut message: Value,
        button: MouseButton,
        count: usize,
        cx: &mut Context<Browser>,
    ) {
        let down = message["event"] == "down";
        if down {
            if browser.pointer_captured() {
                return;
            }
            // The viewer shares button state across the page and DevTools.
            // A hover queued on either layer must not become a drag after down.
            browser.surface.motion.take();
            if let Some(tools) = &browser.inspector {
                tools.surface.motion.take();
            }
        } else if self.surface(browser).and_then(Surface::pressed) != Some(button) {
            return;
        }
        message["button"] = match button {
            MouseButton::Left => "left",
            MouseButton::Middle => "middle",
            MouseButton::Right => "right",
            _ => return,
        }
        .into();
        message["clickCount"] = count.into();
        let release = down.then(|| message.clone());
        let sent = self.send(browser, message, cx);
        if sent || !down {
            let capture = release.map(|mut release| {
                release["event"] = "up".into();
                Capture { button, release }
            });
            if let Some(surface) = self.surface_mut(browser) {
                surface.capture = capture;
            }
        }
    }

    fn press_key(
        self,
        browser: &mut Browser,
        stroke: &Keystroke,
        focus: &gpui::FocusHandle,
        window: &mut Window,
        cx: &mut Context<Browser>,
    ) -> bool {
        let Some(command) = key_event(stroke, "down") else {
            return false;
        };
        let Some(surface) = self.surface_mut(browser) else {
            return false;
        };
        surface.blur.get_or_insert_with(|| {
            cx.on_blur(focus, window, move |browser, _, cx| {
                self.release_keys(browser, cx);
            })
        });
        let code = command["code"].as_str().unwrap_or_default().to_owned();
        // Repeats share one reservation with the original press.
        let first = surface.held.insert(code.clone(), stroke.clone()).is_none();
        if !self.send(browser, command, cx)
            && first
            && let Some(surface) = self.surface_mut(browser)
        {
            surface.held.remove(&code);
        }
        true
    }

    fn release_key(self, browser: &mut Browser, command: Value, cx: &mut Context<Browser>) {
        // Flush while the release slot is still reserved.
        self.flush_move(browser, cx);
        if let Some(surface) = self.surface_mut(browser)
            && let Some(code) = command["code"].as_str()
            && surface.held.remove(code).is_some()
        {
            self.dispatch(browser, command, cx);
        }
    }

    fn render(self, pane: &Browser, cx: &Context<Browser>) -> Div {
        let (surface, focus, id) = match self {
            Self::Page => (&pane.surface, &pane.focus, "browser-page"),
            Self::Inspector => {
                let Some(tools) = &pane.inspector else {
                    return div();
                };
                (&tools.surface, &tools.focus, "browser-inspector")
            }
        };
        if !surface.frame.ready() {
            return div().size_full();
        }
        let key_focus = focus.clone();
        let mut stage = surface
            .frame
            .fill_stage(id, focus)
            .debug_selector(move || id.into())
            .cursor(surface.cursor)
            .occlude()
            .on_mouse_move(
                cx.listener(move |this, event: &gpui::MouseMoveEvent, window, cx| {
                    self.schedule_move(this, event, window, cx);
                }),
            )
            .on_scroll_wheel(
                cx.listener(move |this, event: &gpui::ScrollWheelEvent, _, cx| {
                    if let Some(mut message) = self.surface(this).and_then(|surface| {
                        surface.pointer(event.position, event.modifiers, "wheel")
                    }) {
                        let delta = event.delta.pixel_delta(px(16.));
                        message["deltaX"] = (-f32::from(delta.x)).into();
                        message["deltaY"] = (-f32::from(delta.y)).into();
                        // Hover stays on the frame callback. Interleaving moves
                        // forces the sidecar to drain its wheel pipeline.
                        if let Some((layer, _)) = this.captured_pointer() {
                            layer.flush_move(this, cx);
                        }
                        self.dispatch(this, message, cx);
                        cx.stop_propagation();
                    }
                }),
            )
            .on_key_down(
                cx.listener(move |this, event: &gpui::KeyDownEvent, window, cx| {
                    let key = &event.keystroke;
                    if paste(key) {
                        // A held shortcut can repeat on a different surface after focus moves.
                        if !event.is_held
                            && let Some(text) = cx
                                .read_from_clipboard()
                                .and_then(|item| item.text())
                                .filter(|text| !text.is_empty())
                        {
                            self.send(this, json!({"type":"paste","text":text}), cx);
                        }
                    } else if !self.press_key(this, key, &key_focus, window, cx) {
                        return;
                    }
                    cx.stop_propagation();
                }),
            )
            .on_key_up(cx.listener(move |this, event: &gpui::KeyUpEvent, _, cx| {
                if let Some(message) = key_event(&event.keystroke, "up") {
                    self.release_key(this, message, cx);
                    cx.stop_propagation();
                }
            }));
        for button in [MouseButton::Left, MouseButton::Middle, MouseButton::Right] {
            let up = || {
                cx.listener(move |this, event: &gpui::MouseUpEvent, _, cx| {
                    if let Some(message) = self
                        .surface(this)
                        .and_then(|surface| surface.pointer(event.position, event.modifiers, "up"))
                    {
                        self.click(this, message, event.button, event.click_count, cx);
                    }
                })
            };
            let focus = focus.clone();
            stage = stage
                .on_mouse_down(
                    button,
                    cx.listener(move |this, event: &gpui::MouseDownEvent, window, cx| {
                        if let Some(message) = self.surface(this).and_then(|surface| {
                            surface.pointer(event.position, event.modifiers, "down")
                        }) {
                            focus.focus(window);
                            self.click(this, message, event.button, event.click_count, cx);
                        }
                    }),
                )
                .on_mouse_up(button, up())
                .on_mouse_up_out(button, up());
        }
        div().size_full().min_h_0().min_w_0().child(stage)
    }
}

impl Browser {
    // A delayed wheel can outlive both pointer capture and keyboard focus.
    pub(super) fn observe_input(
        ctx: &super::PaneContext,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Vec<gpui::Subscription> {
        let Some(host) = ctx.shell.upgrade() else {
            return Vec::new();
        };
        let check = |pane: &mut Browser, window: &mut Window, cx: &mut Context<Browser>| {
            let visible = Layer::visible(pane, window, cx);
            if !visible
                && (pane.pointer_captured() || pane.held_keys() > 0 || !pane.backlog.is_empty())
            {
                pane.hide_input(cx);
            }
            if let Some(preview) = &pane.preview {
                let active = visible && pane.local();
                if active != preview.read(cx).polling() {
                    preview.update(cx, |preview, cx| preview.set_visible(active, cx));
                }
            }
        };
        // The host registers the browser's entity after constructing its children.
        cx.defer_in(window, check);
        vec![
            cx.observe_in(&host, window, move |pane, _, window, cx| {
                check(pane, window, cx)
            }),
            cx.observe_window_activation(window, check),
            cx.observe_window_bounds(window, check),
        ]
    }

    fn hide_input(&mut self, cx: &mut Context<Self>) {
        if !self.backlog.hide() {
            self.input = None;
            self.switching = None;
        }
        for layer in [Layer::Page, Layer::Inspector] {
            layer.cancel_capture(self, cx);
            layer.release_keys(self, cx);
        }
    }

    pub(super) fn held_keys(&self) -> usize {
        self.surface.held.len()
            + self
                .inspector
                .as_ref()
                .map_or(0, |tools| tools.surface.held.len())
    }

    fn captured_pointer(&self) -> Option<(Layer, MouseButton)> {
        [Layer::Page, Layer::Inspector]
            .into_iter()
            .find_map(|layer| Some((layer, layer.surface(self)?.pressed()?)))
    }

    pub(super) fn pointer_captured(&self) -> bool {
        self.captured_pointer().is_some()
    }

    pub(super) fn update_cursor(&mut self, tab: &str, keyword: &str, cx: &mut Context<Self>) {
        if !tab.is_empty()
            && let Some(surface) = self.target_surface(tab)
            && surface.set_cursor(keyword)
        {
            gpui::App::notify(cx, self.stage.entity_id());
        }
    }

    fn stage(&self, cx: &Context<Self>) -> Div {
        let parent = div()
            .relative()
            .flex_1()
            .min_h_0()
            .min_w_0()
            .overflow_hidden();
        // The viewport still measures this stage before the first frame, but neither
        // the page nor a docked inspector may capture input until the page is visible.
        if !self.surface.frame.ready() {
            return parent.debug_selector(|| "browser-await-frame".into());
        }
        let page = Layer::Page.render(self, cx);
        let custom = self.viewport.preset()
            == harness_wire::harness::agent::v1::browser_viewport::Preset::Custom
            && self.state.as_ref().is_some_and(|state| !state.real_chrome);
        let (image, layers) = if let Some(inspector) = &self.inspector {
            let slot = inspector.slot;
            (
                inspector.outer,
                div()
                    .relative()
                    .size_full()
                    .child(Layer::Inspector.render(self, cx))
                    .child(
                        page.absolute()
                            .left(gpui::relative(slot.origin.x))
                            .top(gpui::relative(slot.origin.y))
                            .w(gpui::relative(slot.size.width))
                            .h(gpui::relative(slot.size.height)),
                    ),
            )
        } else {
            (self.surface.css, page)
        };
        let pane = cx.weak_entity();
        let projection = self.surface.projection.clone();
        parent.child(
            gpui::canvas(
                move |bounds, window, cx| {
                    let drawn = projection.project(bounds, image, custom, window, cx);
                    let mut layers = layers.into_any_element();
                    layers.prepaint_as_root(drawn.origin, drawn.size.into(), window, cx);
                    layers
                },
                move |_, mut layers, window, cx| {
                    // A drag belongs to the layer that accepted the press, even
                    // over another layer or outside the painted browser stage.
                    window.on_mouse_event(
                        move |event: &gpui::MouseMoveEvent, phase, window, cx| {
                            if phase.capture()
                                && let Some(button) = event.pressed_button
                                && let Some(pane) = pane.upgrade()
                                && let Some((layer, pressed)) = pane.read(cx).captured_pointer()
                                && pressed == button
                            {
                                cx.stop_propagation();
                                pane.update(cx, |browser, cx| {
                                    layer.schedule_move(browser, event, window, cx)
                                });
                            }
                        },
                    );
                    layers.paint(window, cx);
                },
            )
            .size_full(),
        )
    }
}

#[cfg(test)]
mod input_tests {
    use super::*;

    #[gpui::test]
    fn pointer_bursts_keep_the_latest_move_per_surface_and_cancel_on_clear(
        cx: &mut gpui::TestAppContext,
    ) {
        let mut page = Surface::default();
        let tools = Surface::default();
        let mut event = gpui::MouseMoveEvent::default();
        let pending = page.queue_move(&event).unwrap();
        let inspector = tools.queue_move(&event).unwrap();
        for x in 1..=100 {
            event.position.x = px(x as f32);
            event.pressed_button = Some(MouseButton::Left);
            event.modifiers.shift = true;
            assert!(page.queue_move(&event).is_none());
        }
        let last = pending.upgrade().unwrap().take().unwrap();
        assert_eq!(last.position.x, px(100.));
        assert!(last.dragging() && last.modifiers.shift);
        assert_eq!(
            inspector.upgrade().unwrap().take().unwrap().position.x,
            px(0.)
        );
        drop(pending);
        let stale = page.queue_move(&event).unwrap();
        cx.update(|cx| page.clear(None, cx));
        assert!(stale.upgrade().is_none());
        assert!(page.queue_move(&event).is_some());
    }

    #[test]
    fn synchronous_drag_flushes_keep_one_frame_callback_and_the_latest_hover() {
        let surface = Surface::default();
        let mut event = gpui::MouseMoveEvent {
            pressed_button: Some(MouseButton::Left),
            ..Default::default()
        };
        let mut callbacks = Vec::new();
        // Wheels during a drag must flush the move before sending the delta.
        // None of these synchronous sends consumes the next-frame callback.
        for x in 0..120 {
            event.position.x = px(x as f32);
            callbacks.extend(surface.queue_move(&event));
            let sent = surface.motion.take().expect("move before wheel");
            assert_eq!(sent.position, event.position);
            assert!(sent.dragging());
        }
        event.pressed_button = None;
        event.position.x = px(120.);
        callbacks.extend(surface.queue_move(&event));
        assert_eq!(callbacks.len(), 1);
        let queued = callbacks.pop().unwrap().upgrade().unwrap();
        let last = queued.take().expect("hover after release");
        assert_eq!(last.position, event.position);
        assert!(!last.dragging());
        assert!(
            surface.queue_move(&event).is_some(),
            "next frame must rearm"
        );
    }

    #[gpui::test]
    fn detached_motion_discards_hover_and_releases_a_captured_drag_once(
        cx: &mut gpui::TestAppContext,
    ) {
        use super::super::navigation::tabs::docked_browser;
        // The isolated fixture retains a painted view with no mounted host.
        let (pane, cx, commands) = docked_browser(cx, 2);
        let page = cx.debug_bounds("browser-page").unwrap().center();
        let inspector = cx.debug_bounds("browser-inspector").unwrap();
        let tools = gpui::point(inspector.right() - px(10.), inspector.center().y);
        cx.simulate_mouse_move(page, None, Default::default());
        cx.update(|window, cx| {
            pane.update(cx, |browser, cx| {
                let queued = browser.surface.motion.take().expect("queued page hover");
                browser.surface.motion.set(Some(queued));
                Layer::Page.finish_move(browser, window, cx);
                assert!(browser.surface.motion.take().is_none());
            })
        });
        assert!(commands.is_empty());
        cx.simulate_mouse_down(tools, MouseButton::Left, Default::default());
        cx.simulate_mouse_move(page, Some(MouseButton::Left), Default::default());
        cx.update(|window, cx| {
            pane.update(cx, |browser, cx| {
                assert!(browser.pointer_captured());
                Layer::Inspector.finish_move(browser, window, cx);
                assert!(!browser.pointer_captured());
                Layer::Inspector.finish_move(browser, window, cx);
            })
        });
        cx.simulate_mouse_up(page, MouseButton::Left, Default::default());
        for edge in ["down", "up"] {
            let super::super::Frame::Text(text) = commands.try_recv().unwrap() else {
                panic!("expected mouse event")
            };
            let command: Value = serde_json::from_str(&text).unwrap();
            assert_eq!(command["event"], edge);
            assert_eq!(command["tab"], "tools");
        }
        assert!(commands.is_empty());
    }

    #[test]
    fn cursor_updates_ignore_repeats_and_reject_remote_resources() {
        let mut surface = Surface::default();
        assert!(surface.set_cursor("pointer"));
        for keyword in ["pointer", "", "url(icon), text", "TEXT", "grab "] {
            assert!(!surface.set_cursor(keyword));
            assert_eq!(surface.cursor, CursorStyle::PointingHand);
        }
        assert!(surface.set_cursor("text"));
        assert_eq!(surface.cursor, CursorStyle::IBeam);
        assert!(surface.set_cursor("default"));
        assert_eq!(surface.cursor, CursorStyle::Arrow);
    }

    #[gpui::test]
    fn clearing_the_page_cursor_preserves_the_inspector(cx: &mut gpui::TestAppContext) {
        let mut page = Surface::default();
        let mut tools = Surface::default();
        assert!(page.set_cursor("none"));
        assert_eq!(page.cursor, CursorStyle::None);
        assert!(tools.set_cursor("grab"));
        cx.update(|cx| page.clear(None, cx));
        assert_eq!(page.cursor, CursorStyle::Arrow);
        assert_eq!(tools.cursor, CursorStyle::OpenHand);
    }

    #[test]
    fn keyboard_uses_browser_codes_and_cdp_modifiers() {
        let key = Keystroke {
            key: "left".into(),
            key_char: None,
            modifiers: Modifiers {
                shift: true,
                control: true,
                ..Default::default()
            },
        };
        let message = key_event(&key, "down").unwrap();
        assert_eq!(message["modifiers"], 10);
        assert_eq!(message["key"], "ArrowLeft");
        assert_eq!(message["keyCode"], 37);
    }

    #[test]
    fn punctuation_and_digits_preserve_key_identity_on_both_edges() {
        for (key, physical, code, shift) in [
            (".", "Period", 190, false),
            ("?", "Slash", 191, true),
            ("}", "BracketRight", 221, true),
            ("+", "Equal", 187, true),
            ("0", "Digit0", 48, false),
            ("!", "Digit1", 49, true),
        ] {
            let stroke = Keystroke {
                key: key.into(),
                key_char: Some(key.into()),
                modifiers: Modifiers::default(),
            };
            for event in ["down", "up"] {
                let message = key_event(&stroke, event).unwrap();
                assert_eq!(message["key"], key);
                assert_eq!(message["code"], physical);
                assert_eq!(message["keyCode"], code);
                assert_eq!(message["modifiers"], if shift { 8 } else { 0 });
                assert_eq!(
                    message.get("text").and_then(Value::as_str),
                    (event == "down").then_some(key)
                );
            }
        }
    }

    #[test]
    fn function_and_insert_keys_have_browser_names_without_text() {
        for (key, name, code) in [
            ("f1", "F1", 112),
            ("f5", "F5", 116),
            ("f24", "F24", 135),
            ("insert", "Insert", 45),
        ] {
            let stroke = Keystroke {
                key: key.into(),
                key_char: None,
                modifiers: Modifiers::default(),
            };
            let message = key_event(&stroke, "down").unwrap();
            assert_eq!(message["key"], name);
            assert_eq!(message["code"], name);
            assert_eq!(message["keyCode"], code);
            assert!(message.get("text").is_none());
        }
    }

    #[test]
    fn platform_shortcuts_stay_in_the_host_and_keyup_never_repeats_text() {
        let mut key = Keystroke {
            key: "v".into(),
            key_char: None,
            modifiers: Modifiers {
                platform: true,
                ..Default::default()
            },
        };
        assert!(paste(&key));
        assert!(key_event(&key, "up").is_none());
        key.key = "w".into();
        assert!(!paste(&key));
        assert!(key_event(&key, "down").is_none());
        key.modifiers = Modifiers::default();
        key.key_char = Some("ц".into());
        assert_eq!(key_event(&key, "down").unwrap()["text"], "ц");
        assert_eq!(key_event(&key, "down").unwrap()["code"], "KeyW");
        assert!(key_event(&key, "up").unwrap().get("text").is_none());
    }
}
