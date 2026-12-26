use crate::{Theme, row};
use gpui::{App, ClickEvent, ElementId, SharedString, Window, prelude::*, px};

type Handler = Box<dyn Fn(&ClickEvent, &mut Window, &mut App)>;

/// A labeled control with pointer, focus and keyboard states.
#[derive(IntoElement)]
pub struct Button {
    id: ElementId,
    label: SharedString,
    theme: Theme,
    primary: bool,
    disabled: bool,
    handler: Option<Handler>,
}

/// Create an outlined button with a stable element ID and a localized label.
pub fn button(id: impl Into<ElementId>, label: impl Into<SharedString>, theme: Theme) -> Button {
    Button {
        id: id.into(),
        label: label.into(),
        theme,
        primary: false,
        disabled: false,
        handler: None,
    }
}

impl Button {
    /// Emphasize the main action in a group.
    pub fn primary(mut self) -> Self {
        self.primary = true;
        self
    }

    /// Exclude unavailable actions from activation and focus traversal.
    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }

    /// Handle pointer clicks or keyboard activation when enabled.
    pub fn on_click(
        mut self,
        handler: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static,
    ) -> Self {
        self.handler = Some(Box::new(handler));
        self
    }
}

impl RenderOnce for Button {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let theme = self.theme;
        let control = row()
            .id(self.id)
            .flex_none()
            .justify_center()
            .border_1()
            .border_color(theme.line)
            .text_size(px(12.))
            .h(px(30.))
            .px_3()
            .whitespace_nowrap()
            .child(self.label);
        let Some(handler) = self.handler.filter(|_| !self.disabled) else {
            return control.text_color(theme.disabled);
        };

        control
            .cursor_pointer()
            .tab_index(0)
            .map(|control| {
                if self.primary {
                    control
                        .bg(theme.accent)
                        .border_color(theme.accent)
                        .text_color(theme.on_accent)
                        .hover(|s| s.bg(theme.accent_hover))
                        .active(|s| s.bg(theme.strong).text_color(theme.ground))
                        .focus(|s| s.border_color(theme.strong))
                } else {
                    control
                        .text_color(theme.strong)
                        .hover(|s| s.bg(theme.hover))
                        .active(|s| s.bg(theme.raised))
                        .focus(|s| s.border_color(theme.accent))
                }
            })
            .on_click(handler)
    }
}
