//! The session mascot uses the original pixel runs and step timings at native resolution.

use gpui::{Bounds, Div, Task, Timer, canvas, div, fill, point, prelude::*, px, rgb, size};
use harness_ui::Theme;
use std::{sync::LazyLock, time::Duration};

const CAT: &str = include_str!("../../../../legacy/web/app/assets/mascot-cat-animated.svg");
const PIXEL: f32 = 3.;
const SIDE: f32 = 17. * PIXEL;
// The first 11 columns are empty until the laptop appears.
const REST_LEFT: f32 = 11. * PIXEL;

struct Run {
    color: u8,
    x: u8,
    y: u8,
    width: u8,
}

struct Animation {
    frames: Vec<Vec<Run>>,
    steps: Vec<(usize, Duration)>,
}

// This bundled sprite uses only horizontal, one-pixel-high SVG rectangles.
// Decode once, without running a CSS engine or parsing untrusted markup.
static ANIMATION: LazyLock<Animation> =
    LazyLock::new(|| decode().expect("validated mascot sprite"));

fn decode() -> Option<Animation> {
    let mut frames = Vec::new();
    let mut starts = Vec::new();
    let period: f64 = CAT
        .split_once("animation:")?
        .1
        .split_once("ms")?
        .0
        .parse()
        .ok()?;
    for line in CAT.lines() {
        if let Some(keyframes) = line.strip_prefix("@keyframes f") {
            let (frame, keys) = keyframes.split_once('{')?;
            let index: usize = frame.parse().ok()?;
            for key in keys.split('}') {
                if let Some(percent) = key.strip_suffix("%{opacity:1") {
                    let ms = (percent.parse::<f64>().ok()? * period / 100.).round() as u64;
                    starts.push((ms, index));
                }
            }
        }
        if line.starts_with("<g ") {
            let mut runs = Vec::new();
            for path in line.split("<path class=\"").skip(1) {
                let color = *path.as_bytes().first()?;
                for rect in path.split('M').skip(1) {
                    let (x, rest) = rect.split_once(' ')?;
                    let (y, rest) = rest.split_once('h')?;
                    let (width, _) = rest.split_once("v1h-")?;
                    runs.push(Run {
                        color,
                        x: x.parse().ok()?,
                        y: y.parse().ok()?,
                        width: width.parse().ok()?,
                    });
                }
            }
            frames.push(runs);
        }
    }
    starts.sort_unstable();
    starts.push((period as u64, 0));
    let steps = starts
        .windows(2)
        .map(|pair| (pair[0].1, Duration::from_millis(pair[1].0 - pair[0].0)))
        .collect();
    Some(Animation { frames, steps })
}

struct Playback {
    frame: usize,
    _timer: Task<()>,
}

/// Paint the 51-point resting sprite, allowing the typing frames to extend to its left.
pub(super) fn pet() -> Div {
    let theme = Theme::current();

    div().size(px(SIDE)).flex_none().child(
        canvas(
            |_, window, cx| {
                if !window.is_window_active() {
                    return 0;
                }
                let playback = window.use_state::<Playback>(cx, |_, cx| Playback {
                    frame: 0,
                    _timer: cx.spawn(async move |state, cx| {
                        let mut index = 0;
                        loop {
                            Timer::after(ANIMATION.steps[index].1).await;
                            index = (index + 1) % ANIMATION.steps.len();
                            if state
                                .update(cx, |playback, cx| {
                                    playback.frame = ANIMATION.steps[index].0;
                                    cx.notify();
                                })
                                .is_err()
                            {
                                break;
                            }
                        }
                    }),
                });
                playback.read(cx).frame
            },
            move |bounds, frame, window, _| {
                for run in &ANIMATION.frames[frame] {
                    let color = match run.color {
                        b'p' => theme.accent,
                        b's' => theme.muted,
                        _ => rgb(0x09090b),
                    };
                    let origin = bounds.origin
                        + point(
                            px(f32::from(run.x) * PIXEL - REST_LEFT),
                            px(f32::from(run.y) * PIXEL),
                        );
                    let extent = size(px(f32::from(run.width) * PIXEL), px(PIXEL));
                    window.paint_quad(fill(Bounds::new(origin, extent), color));
                }
            },
        )
        .size_full(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sprite_preserves_all_frames_and_the_full_cycle() {
        assert_eq!(ANIMATION.frames.len(), 46);
        assert_eq!(ANIMATION.steps[0], (0, Duration::from_millis(900)));
        let mut duration = Duration::ZERO;
        for &(index, delay) in &ANIMATION.steps {
            let runs = &ANIMATION.frames[index];
            assert!(!runs.is_empty());
            assert!(runs.iter().all(|run| {
                matches!(run.color, b'p' | b's' | b'k') && run.x + run.width <= 30 && run.y < 17
            }));
            assert!(!delay.is_zero());
            duration += delay;
        }
        assert_eq!(duration, Duration::from_millis(14_040));
    }
}
