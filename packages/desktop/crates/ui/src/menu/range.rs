//! Ordered menu choices rendered as a discrete range. The owner supplies the
//! selected item. Only the drag preview belongs to the popup.
use super::*;
use gpui::{
    CursorStyle, Hsla, MouseButton, MouseUpEvent, fill, linear_color_stop, linear_gradient, size,
};
use std::{sync::LazyLock, time::Instant};

const THUMB: f32 = 24.;
pub(super) const HEIGHT: f32 = 74.;

fn index_at(bounds: Bounds<Pixels>, x: Pixels, last: usize) -> usize {
    let width = (bounds.size.width - px(THUMB)).max(px(1.));
    let fraction = ((x - bounds.left() - px(THUMB / 2.)) / width).clamp(0., 1.);
    (fraction * last as f32).round() as usize
}

fn choose(items: &Items, index: usize, window: &mut Window, cx: &mut App) {
    if let Some(Some(item)) = items.get(index)
        && !item.disabled
        && !item.selected
        && let Some(handler) = &item.handler
    {
        handler(&ClickEvent::default(), window, cx);
    }
}

fn selected(items: &Items) -> usize {
    items
        .iter()
        .position(|item| item.as_ref().is_some_and(|item| item.selected))
        .unwrap_or(0)
}

pub(super) fn key(items: &Items, key: &str, window: &mut Window, cx: &mut App) -> bool {
    let current = selected(items);
    let last = items.len().saturating_sub(1);
    let index = match key {
        "left" | "down" => current.saturating_sub(1),
        "right" | "up" => (current + 1).min(last),
        "home" => 0,
        "end" => last,
        _ => return false,
    };
    choose(items, index, window, cx);
    true
}

fn maximum_fill(bounds: Bounds<Pixels>, window: &mut Window, theme: Theme) {
    static START: LazyLock<Instant> = LazyLock::new(Instant::now);
    const PARTICLES: usize = 26;

    let mut end = Hsla::from(theme.accent);
    end.h = (end.h + 24. / 360.).fract();
    window.paint_quad(fill(
        bounds,
        linear_gradient(
            90.,
            linear_color_stop(theme.accent, 0.36),
            linear_color_stop(end, 0.89),
        ),
    ));
    let elapsed = START.elapsed().as_secs_f32();
    for i in 1..=PARTICLES {
        let seconds = 1.8 + (i * 13 % 32) as f32 / 10.;
        let progress = ((elapsed + i as f32 * 1.37) / seconds).fract();
        let radius = px(0.5 + (i * 7 % 11) as f32 / 10.);
        let x = bounds.left() + (bounds.size.width - radius * 2.) * progress;
        let y = bounds.top()
            + bounds.size.height * ((10 + i * 47 % 78) as f32 / 100.)
            + px((progress * std::f32::consts::TAU).sin() * 3.);
        let top = y.clamp(bounds.top(), bounds.bottom() - radius * 2.);
        let alpha = (progress.min(1. - progress) * 7.).min(0.8);
        let rect = Bounds::new(point(x, top), size(radius * 2., radius * 2.));
        window.paint_quad(fill(rect, gpui::hsla(0., 0., 1., alpha)).corner_radii(radius));
    }
    if window.is_window_active() {
        window.request_animation_frame();
    }
}

pub(super) fn panel(
    title: SharedString,
    items: &Rc<Items>,
    state: &Entity<State>,
    current: &State,
    theme: Theme,
) -> AnyElement {
    let last = items.len().saturating_sub(1);
    let index = current
        .dragging
        .unwrap_or_else(|| selected(items))
        .min(last);
    let Some(Some(choice)) = items.get(index) else {
        return div().into_any_element();
    };
    let maximum = last > 0 && index == last;
    let label = row()
        .justify_between()
        .gap_2()
        .text_size(px(12.))
        .line_height(px(20.))
        .text_color(theme.muted)
        .child(title)
        .child(
            div()
                .min_w_0()
                .truncate()
                .text_color(if maximum { theme.accent } else { theme.strong })
                .child(choice.label.clone()),
        )
        .when_some(choice.description.clone(), |row, note| {
            row.child(format!("· {note}"))
        });
    let bounds = Rc::new(Cell::new(Bounds::default()));
    let release = {
        let bounds = bounds.clone();
        let items = items.clone();
        let state = state.clone();
        move |event: &MouseUpEvent, window: &mut Window, cx: &mut App| {
            if state.read(cx).dragging.is_none() {
                return;
            }
            state.update(cx, |state, cx| {
                state.dragging = None;
                cx.notify();
            });
            choose(
                &items,
                index_at(bounds.get(), event.position.x, last),
                window,
                cx,
            );
        }
    };
    let recommended = items
        .iter()
        .position(|item| item.as_ref().is_some_and(|item| item.description.is_some()));
    let track = div()
        .id("menu-range")
        .debug_selector(|| "menu-range".into())
        .w_full()
        .h(px(THUMB))
        .when(last > 0, |track| {
            track
                .cursor(if current.dragging.is_some() {
                    CursorStyle::ClosedHand
                } else {
                    CursorStyle::OpenHand
                })
                .on_mouse_down(MouseButton::Left, {
                    let state = state.clone();
                    let bounds = bounds.clone();
                    move |event, _, cx| {
                        state.update(cx, |state, cx| {
                            state.dragging = Some(index_at(bounds.get(), event.position.x, last));
                            cx.notify();
                        });
                    }
                })
                .on_mouse_move({
                    let state = state.clone();
                    let bounds = bounds.clone();
                    move |event, _, cx| {
                        if let Some(previous) = state.read(cx).dragging {
                            let next = index_at(bounds.get(), event.position.x, last);
                            if previous != next {
                                state.update(cx, |state, cx| {
                                    state.dragging = Some(next);
                                    cx.notify();
                                });
                            }
                        }
                    }
                })
                .on_mouse_up(MouseButton::Left, release.clone())
                .on_mouse_up_out(MouseButton::Left, release)
        })
        .child(
            canvas(
                |_, _, _| (),
                move |rect, _, window, _| {
                    bounds.set(rect);
                    let width = (rect.size.width - px(THUMB)).max(px(0.));
                    let center = |i: usize| {
                        rect.left() + px(THUMB / 2.) + width * (i as f32 / last.max(1) as f32)
                    };
                    let y = rect.top() + px(2.);
                    window.paint_quad(fill(
                        Bounds::new(point(rect.left(), y), size(rect.size.width, px(20.))),
                        theme.line,
                    ));
                    let filled = Bounds::new(
                        point(rect.left(), y),
                        size(center(index) - rect.left(), px(20.)),
                    );
                    if maximum {
                        maximum_fill(filled, window, theme);
                    } else {
                        window.paint_quad(fill(filled, theme.accent));
                        for i in 0..=last {
                            let marked = Some(i) == recommended;
                            let h = px(if marked { 14. } else { 6. });
                            let mut color = if i < index {
                                theme.on_accent
                            } else {
                                theme.strong
                            };
                            color.a *= if marked { 0.9 } else { 0.45 };
                            window.paint_quad(fill(
                                Bounds::new(
                                    point(center(i), rect.center().y - h / 2.),
                                    size(px(1.), h),
                                ),
                                color,
                            ));
                        }
                    }
                    window.paint_quad(fill(
                        Bounds::new(
                            point(center(index) - px(THUMB / 2.), rect.top()),
                            size(px(THUMB), px(THUMB)),
                        ),
                        theme.strong,
                    ));
                },
            )
            .size_full(),
        );
    column()
        .p(px(6.))
        .gap_2()
        .child(label)
        .child(track)
        .into_any_element()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pointer_clamps_to_the_end_stops_and_snaps_to_the_nearest_tick() {
        let bounds = Bounds::new(point(px(20.), px(5.)), size(px(224.), px(24.)));
        for (x, expected) in [(0., 0), (32., 0), (81., 0), (82., 1), (182., 2), (444., 2)] {
            assert_eq!(index_at(bounds, px(x), 2), expected);
        }
        assert_eq!(index_at(bounds, px(210.), 0), 0);
    }

    struct Levels(usize);
    impl Render for Levels {
        fn render(&mut self, _: &mut Window, cx: &mut gpui::Context<Self>) -> impl IntoElement {
            let levels = (0..3).map(|i| {
                menu_item(i.to_string())
                    .selected(i == self.0)
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.0 = i;
                        cx.notify();
                    }))
            });
            column().child(
                menu(
                    "range",
                    div().debug_selector(|| "levels".into()).child("Levels"),
                    Theme::dark(),
                )
                .range("Levels")
                .items(levels),
            )
        }
    }

    #[gpui::test]
    fn keyboard_and_drag_commit_only_the_chosen_value(cx: &mut gpui::TestAppContext) {
        let (owner, cx) = cx.add_window_view(|_, _| Levels(1));
        cx.simulate_resize(size(px(500.), px(500.)));
        cx.run_until_parked();
        let button = cx.debug_bounds("levels").unwrap().center();
        cx.simulate_mouse_move(button, None, Default::default());
        cx.simulate_click(button, Default::default());
        cx.run_until_parked();
        cx.simulate_keystrokes("right");
        owner.read_with(cx, |levels, _| assert_eq!(levels.0, 2));
        let track = cx.debug_bounds("menu-range").unwrap();
        let start = point(track.right() - px(12.), track.center().y);
        let end = point(track.left() - px(20.), track.center().y);
        cx.simulate_mouse_move(start, None, Default::default());
        cx.simulate_mouse_down(start, MouseButton::Left, Default::default());
        cx.simulate_mouse_move(track.center(), Some(MouseButton::Left), Default::default());
        owner.read_with(cx, |levels, _| assert_eq!(levels.0, 2));
        cx.simulate_mouse_up(end, MouseButton::Left, Default::default());
        owner.read_with(cx, |levels, _| assert_eq!(levels.0, 0));
        cx.simulate_keystrokes("escape right");
        owner.read_with(cx, |levels, _| assert_eq!(levels.0, 0));
    }
}
