use crate::{Button, Theme, column, copy_button, icon_button, row, tooltip};
use gpui::{App, ClickEvent, Div, ElementId, SharedString, Stateful, Window, div, prelude::*, px};
use harness_locales::tt;

/// A copyable suggestion with an optional insertion action supplied by its owner.
#[derive(IntoElement)]
pub struct Suggestion {
    view: Stateful<Div>,
    insert: Button,
    actionable: bool,
}

/// Display a text snippet and optional supporting description, with full text on hover.
pub fn suggestion(
    id: impl Into<ElementId>,
    text: impl Into<SharedString>,
    description: impl Into<SharedString>,
    theme: Theme,
) -> Suggestion {
    let text = text.into();
    let description = description.into();
    let empty = text.is_empty();
    let caption = column()
        .min_w_0()
        .flex_1()
        .child(
            div()
                .truncate()
                .text_color(theme.strong)
                .child(text.clone()),
        )
        .when(!description.is_empty(), |view| {
            view.child(
                div()
                    .truncate()
                    .text_size(px(11.5))
                    .text_color(theme.muted)
                    .child(description.clone()),
            )
        });
    let details = if description.is_empty() {
        text.clone()
    } else {
        format!("{text}\n{description}").into()
    };
    let view = row()
        .id(id)
        .flex_none()
        .gap(px(6.))
        .tooltip(tooltip(details))
        .child(caption)
        .child(
            copy_button("copy", "copy", tt("Copy"), theme, move || text.to_string())
                .disabled(empty),
        );
    Suggestion {
        view,
        insert: icon_button("insert", "plus", tt("Add to message"), theme).disabled(empty),
        actionable: false,
    }
}

impl Suggestion {
    /// Show the insert button and delegate activation to the owning editor.
    pub fn on_click(
        mut self,
        handler: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static,
    ) -> Self {
        self.insert = self.insert.on_click(handler);
        self.actionable = true;
        self
    }
}

impl RenderOnce for Suggestion {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        self.view
            .when(self.actionable, |view| view.child(self.insert))
    }
}
