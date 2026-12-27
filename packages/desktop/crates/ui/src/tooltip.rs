use crate::Theme;
use gpui::{AnyView, App, SharedString, Window, div, prelude::*, px};
use std::{
    cell::{Cell, RefCell},
    rc::Rc,
};

#[derive(Default)]
struct HintState {
    label: RefCell<SharedString>,
    visible: Cell<Option<gpui::Bounds<gpui::Pixels>>>,
    generation: Cell<usize>,
}

enum Tooltip {
    Fixed(SharedString),
    Live(Rc<HintState>),
}

#[derive(IntoElement)]
struct LiveHint {
    id: &'static str,
    target: gpui::Div,
    label: SharedString,
}

pub(crate) fn live_hint(
    id: &'static str,
    target: gpui::Div,
    label: SharedString,
) -> impl IntoElement {
    LiveHint { id, target, label }
}

impl RenderOnce for LiveHint {
    fn render(self, window: &mut Window, _: &mut App) -> impl IntoElement {
        if self.label.is_empty() {
            return self.target.id(self.id);
        }
        // GPUI retains both the pending builder and the visible view across renders.
        let state = window.with_global_id(self.id.into(), |id, window| {
            window.with_element_state(id, |previous: Option<Rc<HintState>>, _| {
                let state = previous.unwrap_or_default();
                state.label.replace(self.label);
                (state.clone(), state)
            })
        });
        let geometry = state.clone();
        self.target
            .id((self.id, state.generation.get()))
            .relative()
            .tooltip(move |_, cx| cx.new(|_| Tooltip::Live(state.clone())).into())
            .child(
                gpui::canvas(
                    move |bounds, window, cx| {
                        let current = bounds.intersect(&window.content_mask().bounds);
                        let previous = geometry.visible.replace(Some(current));
                        let pointer = window.mouse_position();
                        if !current.contains(&pointer)
                            && previous.is_some_and(|old| old.contains(&pointer))
                        {
                            // A delayed tooltip keeps its original hitbox. Retire its passive
                            // target only if layout moved it away from a stationary pointer.
                            geometry
                                .generation
                                .set(geometry.generation.get().wrapping_add(1));
                            let owner = window.current_view();
                            cx.defer(move |cx| cx.notify(owner));
                        }
                    },
                    |_, _, _, _| {},
                )
                .absolute()
                .inset_0(),
            )
    }
}

impl Render for Tooltip {
    fn render(&mut self, window: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::current();

        let label = match self {
            Self::Fixed(text) => text.clone(),
            Self::Live(state) => {
                if !state
                    .visible
                    .get()
                    .is_some_and(|bounds| bounds.contains(&window.mouse_position()))
                {
                    return div();
                }
                state.label.borrow().clone()
            }
        };
        let view = div();
        #[cfg(test)]
        let view = view.child(PaintedHints::marker(Some(label.clone())));
        view.px_2()
            .py_1()
            .max_w(px(360.))
            .text_size(px(12.))
            .rounded(px(5.))
            .border_1()
            .border_color(theme.line_strong)
            .bg(theme.surface)
            .text_color(theme.text)
            .child(label)
    }
}

/// Build a tooltip for a translated label, including on unavailable controls.
pub fn tooltip(
    label: impl Into<SharedString>,
) -> impl Fn(&mut Window, &mut App) -> AnyView + 'static {
    let label = label.into();
    move |_, cx| cx.new(|_| Tooltip::Fixed(label.clone())).into()
}

// GPUI recycles debug bounds between frames. The root paints before its tooltip
// overlay, so reset the probe there and record only labels painted in this frame.
#[cfg(test)]
#[derive(Clone, Default)]
pub(crate) struct PaintedHints(Rc<RefCell<Vec<SharedString>>>);

#[cfg(test)]
impl gpui::Global for PaintedHints {}

#[cfg(test)]
impl PaintedHints {
    pub(crate) fn install(cx: &mut gpui::TestAppContext) -> Self {
        let probe = Self::default();
        cx.update(|cx| cx.set_global(probe.clone()));
        probe
    }

    pub(crate) fn marker(label: Option<SharedString>) -> impl IntoElement {
        gpui::canvas(
            |_, _, _| (),
            move |_, _, _, cx| {
                if let Some(probe) = cx.try_global::<Self>() {
                    let mut painted = probe.0.borrow_mut();
                    match label {
                        Some(label) => painted.push(label),
                        None => painted.clear(),
                    }
                }
            },
        )
        .absolute()
        .inset_0()
    }

    pub(crate) fn assert_visible(&self, expected: &[&str]) {
        let painted = self.0.borrow();
        let labels: Vec<&str> = painted.iter().map(|text| text.as_ref()).collect();
        assert_eq!(labels.as_slice(), expected);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[gpui::test]
    fn a_shrinking_label_cannot_show_its_hint_over_the_adjacent_tab(cx: &mut gpui::TestAppContext) {
        struct Strip(f32);
        impl Render for Strip {
            fn render(&mut self, _: &mut Window, _: &mut gpui::Context<Self>) -> impl IntoElement {
                crate::row()
                    .h(px(40.))
                    .child(PaintedHints::marker(None))
                    .child(live_hint("a", div().w(px(self.0)).h_full(), "old".into()))
                    .child(live_hint("b", div().w(px(160.)).h_full(), "next".into()))
            }
        }
        let hints = PaintedHints::install(cx);
        let (view, cx) = cx.add_window_view(|_, _| Strip(160.));
        cx.simulate_resize(gpui::size(px(480.), px(200.)));
        cx.run_until_parked();
        cx.simulate_mouse_move(gpui::point(px(120.), px(20.)), None, Default::default());
        cx.run_until_parked();
        cx.background_executor
            .advance_clock(Duration::from_millis(250));
        view.update(cx, |view, cx| {
            view.0 = 80.;
            cx.notify();
        });
        cx.run_until_parked();
        cx.background_executor
            .advance_clock(Duration::from_millis(350));
        cx.run_until_parked();
        hints.assert_visible(&[]);
        cx.simulate_mouse_move(gpui::point(px(121.), px(20.)), None, Default::default());
        cx.run_until_parked();
        cx.background_executor
            .advance_clock(Duration::from_millis(550));
        cx.run_until_parked();
        hints.assert_visible(&["next"]);
        view.update(cx, |view, cx| {
            view.0 = 160.;
            cx.notify();
        });
        cx.run_until_parked();
        hints.assert_visible(&[]);
    }
}
