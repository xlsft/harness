//! Native accessibility and CSS timing used by shared animation primitives.

use gpui::{App, Global};

struct Preference(fn() -> bool);
impl Global for Preference {}

/// Register the host accessibility reader once at application startup.
pub fn install(read: fn() -> bool, cx: &mut App) {
    cx.set_global(Preference(read));
}

/// Optional motion requires a host that can report the user's current preference.
pub fn allowed(cx: &App) -> bool {
    cx.try_global::<Preference>()
        .is_some_and(|preference| !(preference.0)())
}

/// Sample the reference stylesheet's ease-out curve at a normalized time.
pub fn ease_out(time: f32) -> f32 {
    bezier(time, (0., 0.), (0.2, 1.))
}

pub(crate) fn bezier(time: f32, first: (f32, f32), second: (f32, f32)) -> f32 {
    if time <= 0. || time >= 1. {
        return time.clamp(0., 1.);
    }
    let coordinate = |t: f32, a: f32, b: f32| {
        let u = 1. - t;
        3. * u * t * (u * a + t * b) + t * t * t
    };
    let (mut low, mut high) = (0., 1.);
    for _ in 0..24 {
        let t = (low + high) * 0.5;
        if coordinate(t, first.0, second.0) < time {
            low = t;
        } else {
            high = t;
        }
    }
    coordinate((low + high) * 0.5, first.1, second.1)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ease_out_reaches_half_distance_after_one_fifth_of_the_duration() {
        assert_eq!(ease_out(0.), 0.);
        assert!((ease_out(0.2) - 0.5).abs() < 1e-6);
        assert_eq!(ease_out(1.), 1.);
    }

    #[gpui::test]
    fn missing_or_reduced_host_preferences_disable_optional_transitions(
        cx: &mut gpui::TestAppContext,
    ) {
        cx.update(|cx| {
            assert!(!allowed(cx));
            install(|| false, cx);
            assert!(allowed(cx));
            install(|| true, cx);
            assert!(!allowed(cx));
        });
    }
}
