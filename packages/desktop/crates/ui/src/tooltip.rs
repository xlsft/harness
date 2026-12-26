use crate::Theme;
use gpui::{AnyView, App, SharedString, Window, div, prelude::*, px};

struct Tooltip(SharedString);

impl Render for Tooltip {
    fn render(&mut self, window: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::from_appearance(window.appearance());
        div()
            .px_2()
            .py_1()
            .max_w(px(360.))
            .text_size(px(12.))
            .rounded(px(5.))
            .border_1()
            .border_color(theme.line_strong)
            .bg(theme.surface)
            .text_color(theme.text)
            .child(self.0.clone())
    }
}

/// Build a tooltip for a translated label, including on unavailable controls.
pub fn tooltip(
    label: impl Into<SharedString>,
) -> impl Fn(&mut Window, &mut App) -> AnyView + 'static {
    let label = label.into();
    move |_, cx| cx.new(|_| Tooltip(label.clone())).into()
}
