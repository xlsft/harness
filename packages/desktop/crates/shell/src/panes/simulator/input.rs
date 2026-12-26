//! A gesture and a text batch always belong to the current device stream.

use gpui::{Context, Keystroke, Pixels, Point, Task, Timer};
use harness_wire::harness::agent::v1::{
    SimulatorSwipe, SimulatorTap, simulator_input_request::Input,
};
use std::time::{Duration, Instant};

use super::Simulator;

const INPUT_BATCH: Duration = Duration::from_millis(150);
const SWIPE_DISTANCE: f32 = 6.;
const SWIPE_MIN_MS: i32 = 100;
const SWIPE_MAX_MS: i32 = 2000;
const LONG_PRESS_MS: i32 = 500;

struct Press {
    at: Instant,
    pixels: Point<Pixels>,
    origin: Point<f32>,
}

impl Press {
    fn finish(self, position: Point<Pixels>, end: Point<f32>, held: Duration) -> Input {
        let distance =
            f32::from(position.x - self.pixels.x).hypot(f32::from(position.y - self.pixels.y));
        let duration = (held.as_secs_f64() * 1000.).round() as i32;
        if distance < SWIPE_DISTANCE {
            return Input::Tap(SimulatorTap {
                x: self.origin.x.into(),
                y: self.origin.y.into(),
                duration_ms: if duration > LONG_PRESS_MS {
                    duration
                } else {
                    0
                },
            });
        }
        Input::Swipe(SimulatorSwipe {
            from_x: self.origin.x.into(),
            from_y: self.origin.y.into(),
            to_x: end.x.into(),
            to_y: end.y.into(),
            duration_ms: duration.clamp(SWIPE_MIN_MS, SWIPE_MAX_MS),
        })
    }
}

fn key(stroke: &Keystroke) -> Option<Input> {
    let mods = stroke.modifiers;
    let shortcut = mods.control || mods.alt || mods.platform;
    let key = match stroke.key.as_str() {
        "enter" => "return",
        "backspace" => "delete",
        "delete" => "forward_delete",
        "left" | "right" | "up" | "down" | "home" | "end" | "tab" | "escape" => stroke.key.as_str(),
        "pageup" => "page_up",
        "pagedown" => "page_down",
        "space" if shortcut => "space",
        value if shortcut && value.chars().count() == 1 => value,
        _ if shortcut => return None,
        "space" => return Some(Input::Text(" ".into())),
        _ => {
            let text = stroke.key_char.as_deref().unwrap_or(&stroke.key);
            return (text.chars().count() == 1 && !text.chars().any(char::is_control))
                .then(|| Input::Text(text.into()));
        }
    };
    let mut keys = String::new();
    for (enabled, prefix) in [
        (mods.control, "ctrl+"),
        (mods.alt, "alt+"),
        (mods.platform, "cmd+"),
        (shortcut && mods.shift, "shift+"),
    ] {
        if enabled {
            keys.push_str(prefix)
        }
    }
    keys.push_str(&key.to_lowercase());
    Some(Input::Keys(keys))
}

#[derive(Default)]
pub(super) struct Pending {
    press: Option<Press>,
    text: String,
    timer: Option<Task<()>>,
}

impl Simulator {
    pub(super) fn cancel_gesture(&mut self) {
        self.pending.press = None;
    }

    pub(super) fn down(&mut self, position: Point<Pixels>) {
        if self.pending.press.is_none()
            && let Some(origin) = self.surface.fraction(position, true)
        {
            self.pending.press = Some(Press {
                at: Instant::now(),
                pixels: position,
                origin,
            });
        }
    }

    pub(super) fn up(&mut self, position: Point<Pixels>, cx: &mut Context<Self>) {
        let (Some(press), Some(end)) = (
            self.pending.press.take(),
            self.surface.fraction(position, true),
        ) else {
            return;
        };
        let held = press.at.elapsed();
        self.send(press.finish(position, end, held), cx);
    }

    fn flush(&mut self, cx: &mut Context<Self>) {
        self.pending.timer = None;
        let text = std::mem::take(&mut self.pending.text);
        if !text.is_empty() {
            self.send(Input::Text(text), cx);
        }
    }

    pub(super) fn type_key(&mut self, stroke: &Keystroke, cx: &mut Context<Self>) {
        let Some(input) = key(stroke) else { return };
        cx.stop_propagation();
        if let Input::Text(text) = input {
            self.pending.text.push_str(&text);
            self.pending.timer = Some(cx.spawn(async |owner, cx| {
                Timer::after(INPUT_BATCH).await;
                let _ = owner.update(cx, |this, cx| this.flush(cx));
            }));
            return;
        }
        self.flush(cx);
        self.send(input, cx);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use gpui::{point, px};

    #[test]
    fn text_and_shortcuts_follow_the_hid_protocol() {
        let mut stroke = Keystroke::parse("a").unwrap();
        stroke.key_char = Some("ф".into());
        assert_eq!(key(&stroke), Some(Input::Text("ф".into())));
        for (stroke, expected) in [
            ("backspace", "delete"),
            ("delete", "forward_delete"),
            ("enter", "return"),
            ("shift-left", "left"),
            ("ctrl-shift-a", "ctrl+shift+a"),
            ("pageup", "page_up"),
        ] {
            assert_eq!(
                key(&Keystroke::parse(stroke).unwrap()),
                Some(Input::Keys(expected.into()))
            );
        }
    }

    #[test]
    fn gesture_thresholds_keep_tap_origin_and_bound_swipe_duration() {
        let gesture = |dx: f32, ms| {
            Press {
                at: Instant::now(),
                pixels: point(px(2.), px(5.)),
                origin: point(0.5, 0.25),
            }
            .finish(
                point(px(2. + dx), px(5.)),
                point(1., 0.),
                Duration::from_millis(ms),
            )
        };
        for (held, duration) in [(500, 0), (501, 501)] {
            assert_eq!(
                gesture(5.9, held),
                Input::Tap(SimulatorTap {
                    x: 0.5,
                    y: 0.25,
                    duration_ms: duration
                })
            );
        }
        for (held, duration) in [(7, 100), (210, 210), (2300, 2000)] {
            assert_eq!(
                gesture(6., held),
                Input::Swipe(SimulatorSwipe {
                    from_x: 0.5,
                    from_y: 0.25,
                    to_x: 1.,
                    to_y: 0.,
                    duration_ms: duration
                })
            );
        }
    }
}
