//! Presentation-only Fit motion. Chrome still receives the debounced final size.
use gpui::{App, Bounds, Pixels, Size, Window};
use std::{
    cell::Cell,
    rc::Rc,
    time::{Duration, Instant},
};

const FIT_DURATION: Duration = Duration::from_millis(75);

#[derive(Clone, Copy)]
struct Axis {
    from: Pixels,
    to: Pixels,
    start: Instant,
    reverse: Pixels,
    duration: Duration,
}

impl Axis {
    fn settled(to: Pixels, start: Instant) -> Self {
        Self {
            from: to,
            to,
            start,
            reverse: to,
            duration: FIT_DURATION,
        }
    }

    fn sample(&mut self, goal: Pixels, now: Instant) -> Pixels {
        let elapsed = now.saturating_duration_since(self.start);
        let t = if self.from == self.to || elapsed >= self.duration {
            1.
        } else {
            harness_ui::motion::ease_out(elapsed.as_secs_f32() / self.duration.as_secs_f32())
        };
        let current = if t >= 1. {
            self.to
        } else {
            self.from + (self.to - self.from) * t
        };
        if current == goal {
            *self = Self::settled(goal, now);
        } else if self.to != goal {
            // CSS shortens a reversal by the eased distance still outstanding
            // on the interrupted transition, including successive reversals.
            let duration = if goal == self.reverse {
                FIT_DURATION.saturating_sub(self.duration.mul_f32(1. - t))
            } else {
                FIT_DURATION
            };
            *self = Self {
                from: current,
                to: goal,
                start: now,
                reverse: self.to,
                duration,
            };
        }
        current
    }
}

#[derive(Clone, Copy)]
struct Transition {
    width: Axis,
    height: Axis,
}

impl Transition {
    fn settled(size: Size<Pixels>, now: Instant) -> Self {
        Self {
            width: Axis::settled(size.width, now),
            height: Axis::settled(size.height, now),
        }
    }

    fn at(&self, goal: Size<Pixels>) -> bool {
        self.width.from == goal.width
            && self.width.to == goal.width
            && self.height.from == goal.height
            && self.height.to == goal.height
    }

    fn update(&mut self, goal: Size<Pixels>, now: Instant, animate: bool) -> Size<Pixels> {
        if !animate {
            *self = Self::settled(goal, now);
            return goal;
        }
        // CSS transitions each property independently during a diagonal drag.
        gpui::size(
            self.width.sample(goal.width, now),
            self.height.sample(goal.height, now),
        )
    }
}

// Clones share the painted page's lifetime, including its final pointer bounds.
// Replacing the page disconnects any outstanding prepaint from its successor.
#[derive(Default, Clone)]
pub(in crate::panes::browser) struct Projection(Rc<Cell<Option<Transition>>>);

impl Projection {
    pub(in crate::panes::browser) fn project(
        &self,
        area: Bounds<Pixels>,
        image: Size<f32>,
        custom: bool,
        window: &mut Window,
        cx: &App,
    ) -> Bounds<Pixels> {
        let mut rect = super::drawn(area, image, custom);
        let goal = rect.size;
        let Some(mut transition) = self.0.get() else {
            self.0.set(Some(Transition::settled(
                goal,
                cx.background_executor().now(),
            )));
            return rect;
        };
        if transition.at(goal) {
            return rect;
        }
        let animate = custom && window.is_window_active() && harness_ui::motion::allowed(cx);
        let current = transition.update(goal, cx.background_executor().now(), animate);
        self.0.set(Some(transition));
        if current != goal {
            rect.origin.x += (goal.width - current.width) * 0.5;
            rect.size = current;
            // GPUI targets the current Stage view, leaving browser controls untouched.
            window.request_animation_frame();
        }
        rect
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use gpui::{px, size};

    #[test]
    fn alternating_splitter_axes_keep_independent_deadlines_at_sixty_hz() {
        let start = Instant::now();
        let first = size(px(720.), px(392.));
        let wide = size(px(820.), px(392.));
        let end = size(px(820.), px(492.));
        let mut transition = Transition::settled(first, start);
        assert_eq!(transition.update(wide, start, true), first);
        let frame = |index| start + Duration::from_secs_f64(f64::from(index) / 60.);
        let mut previous = transition.update(end, frame(1), true);
        assert!(previous.width > first.width);
        assert_eq!(previous.height, first.height);
        for index in 2..=5 {
            let current = transition.update(end, frame(index), true);
            assert!(current.width >= previous.width && current.height > previous.height);
            previous = current;
        }
        assert_eq!(previous.width, end.width);
        assert!(previous.height < end.height);
        assert_eq!(transition.update(end, frame(6), true), end);
        assert!(transition.at(end));
    }

    #[test]
    fn reversing_fit_preserves_the_drawn_size_and_reduced_motion_stops_it() {
        let start = Instant::now();
        let first = size(px(720.), px(392.));
        let end = size(px(820.), px(492.));
        let mut transition = Transition::settled(first, start);
        assert_eq!(transition.update(end, start, true), first);
        let now = start + Duration::from_millis(15);
        let mid = transition.update(first, now, true);
        assert!((mid.width - px(770.)).abs() < px(0.001));
        assert!((mid.height - px(442.)).abs() < px(0.001));
        assert_eq!(transition.update(first, now, true), mid);
        let mut reverse = transition;
        assert_eq!(
            reverse.update(first, now + Duration::from_millis(38), true),
            first
        );
        assert_eq!(transition.update(first, now, false), first);
        assert!(transition.at(first));
        assert_eq!(transition.update(first, now + FIT_DURATION, true), first);
    }
}
