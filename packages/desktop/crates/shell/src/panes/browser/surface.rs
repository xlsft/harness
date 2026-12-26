//! Frame decoding and input mapping share GPUI's contain geometry.

use super::Browser;
use gpui::{
    App, Context, Div, Keystroke, Modifiers, MouseButton, Pixels, Point, RenderImage, Size, Window,
    div, prelude::*, px, size,
};
use harness_ui::{Theme, decode_frame, pane};
use serde_json::{Value, json};
use std::sync::Arc;

pub(super) struct Picture {
    pub tab: String,
    css: Size<f32>,
    image: Arc<RenderImage>,
}

fn split(bytes: &[u8]) -> Option<(Value, &[u8])> {
    let (size, payload) = bytes.split_at_checked(4)?;
    let length = u32::from_be_bytes(size.try_into().ok()?) as usize;
    let (header, data) = payload.split_at_checked(length)?;
    Some((serde_json::from_slice(header).ok()?, data))
}

impl Picture {
    pub(super) fn decode(bytes: &[u8]) -> Option<Self> {
        let (header, data) = split(bytes)?;
        let dimension = |key: &str| {
            let value = header[key].as_f64()? as f32;
            (value > 0. && value.is_finite()).then_some(value)
        };
        Some(Self {
            tab: header["tab"].as_str()?.to_owned(),
            css: size(dimension("width")?, dimension("height")?),
            image: decode_frame(header["mime"].as_str().unwrap_or("image/jpeg"), data)?,
        })
    }
}

#[derive(Default)]
pub(super) struct Surface {
    frame: harness_ui::Surface,
    css: Size<f32>,
    pressed: Option<MouseButton>,
}

impl Surface {
    pub(super) fn clear(&mut self, window: Option<&mut Window>, cx: &mut App) {
        self.frame.clear(window, cx);
        self.pressed = None;
    }

    pub(super) fn replace(&mut self, picture: Picture, window: &mut Window, cx: &mut App) {
        self.css = picture.css;
        self.frame.replace(picture.image, Some(window), cx);
    }

    fn pointer(&self, position: Point<Pixels>, modifiers: Modifiers, event: &str) -> Option<Value> {
        let position = self.frame.fraction(position, self.pressed.is_some())?;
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
    let (key, code) = match stroke.key.as_str() {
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
        "delete" => ("Delete", 46),
        value if value.len() == 1 => (
            if text.is_empty() { value } else { text },
            value.as_bytes()[0].to_ascii_uppercase(),
        ),
        value => (value, 0),
    };
    let physical = match code {
        b'A'..=b'Z' => format!("Key{}", char::from(code)),
        b'0'..=b'9' => format!("Digit{}", char::from(code)),
        32 => "Space".into(),
        _ => key.to_owned(),
    };
    let mut message = json!({"type":"key","event":event,"key":key,"code":physical,"keyCode":code,"modifiers":mask(stroke.modifiers)});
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

    fn send(self, browser: &mut Browser, mut command: Value, cx: &mut Context<Browser>) -> bool {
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
        if !down && self.surface(browser).and_then(|s| s.pressed) != Some(button) {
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
        if self.send(browser, message, cx) {
            let surface = match self {
                Self::Page => &mut browser.surface,
                Self::Inspector => {
                    let Some(tools) = &mut browser.inspector else {
                        return;
                    };
                    &mut tools.surface
                }
            };
            surface.pressed = down.then_some(button);
        }
    }

    fn render(self, pane: &Browser, theme: Theme, cx: &Context<Browser>) -> Div {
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
            return pane::loading(theme);
        }
        let mut stage = surface
            .frame
            .stage(id, focus, theme)
            .occlude()
            .on_mouse_move(
                cx.listener(move |this, event: &gpui::MouseMoveEvent, _, cx| {
                    if let Some(message) = self.surface(this).and_then(|surface| {
                        surface.pointer(event.position, event.modifiers, "move")
                    }) {
                        self.send(this, message, cx);
                    }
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
                        self.send(this, message, cx);
                        cx.stop_propagation();
                    }
                }),
            )
            .on_key_down(cx.listener(move |this, event: &gpui::KeyDownEvent, _, cx| {
                let key = &event.keystroke;
                if paste(key) {
                    if let Some(text) = cx
                        .read_from_clipboard()
                        .and_then(|item| item.text())
                        .filter(|text| !text.is_empty())
                    {
                        self.send(this, json!({"type":"paste","text":text}), cx);
                    }
                } else if let Some(message) = key_event(key, "down") {
                    self.send(this, message, cx);
                } else {
                    return;
                }
                cx.stop_propagation();
            }))
            .on_key_up(cx.listener(move |this, event: &gpui::KeyUpEvent, _, cx| {
                if let Some(message) = key_event(&event.keystroke, "up") {
                    self.send(this, message, cx);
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
    pub(super) fn stage(&self, theme: Theme, cx: &Context<Self>) -> Div {
        let parent = div()
            .relative()
            .flex_1()
            .min_h_0()
            .min_w_0()
            .overflow_hidden();
        let page = Layer::Page.render(self, theme, cx);
        let Some(inspector) = &self.inspector else {
            return parent.child(page);
        };
        let slot = inspector.slot;
        parent
            .child(Layer::Inspector.render(self, theme, cx))
            .child(
                page.absolute()
                    .left(gpui::relative(slot.origin.x))
                    .top(gpui::relative(slot.origin.y))
                    .w(gpui::relative(slot.size.width))
                    .h(gpui::relative(slot.size.height)),
            )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn binary_envelope_keeps_the_original_payload_and_rejects_short_headers() {
        let header = br#"{"tab":"t1","width":1280,"height":800}"#;
        let mut frame = (header.len() as u32).to_be_bytes().to_vec();
        frame.extend(header);
        frame.extend([0xff, 0xd8, 0xff]);
        let (json, data) = split(&frame).unwrap();
        assert_eq!(json["tab"], "t1");
        assert_eq!(data, &[0xff, 0xd8, 0xff]);
        for invalid in [
            &frame[..3],
            &frame[..6],
            &[255, 255, 255, 255],
            &[0, 0, 0, 1, b'{'],
        ] {
            assert!(split(invalid).is_none());
        }
        assert!(Picture::decode(&frame).is_none());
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
