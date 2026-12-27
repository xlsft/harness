use crate::{Theme, icons::status_icon_with, row, tooltip};
use gpui::{
    App, ClickEvent, ElementId, Rgba, SharedString, Window, prelude::*, px, transparent_black,
};

const ICON_GROUP: &str = "icon-button";
const PRIMARY_HOVER: f32 = 1.10;
const PRIMARY_ACTIVE: f32 = 0.95;

fn brightness(color: Rgba, factor: f32) -> Rgba {
    Rgba {
        r: (color.r * factor).min(1.),
        g: (color.g * factor).min(1.),
        b: (color.b * factor).min(1.),
        ..color
    }
}

type Handler = Box<dyn Fn(&ClickEvent, &mut Window, &mut App)>;

#[derive(Clone, Copy)]
enum Content {
    Label,
    Switch(bool),
    Icon(&'static str),
}

#[derive(Clone, Copy)]
enum Variant {
    Outline,
    Ghost,
    Primary,
    PrimaryIcon(Option<Rgba>),
}

/// A labeled or icon-only action with shared pointer, focus and keyboard behavior.
#[derive(IntoElement)]
pub struct Button {
    id: ElementId,
    label: SharedString,
    content: Content,
    variant: Variant,
    size: f32,
    hit_size: f32,
    color: Option<Rgba>,
    hover_group: Option<&'static str>,
    selected: bool,
    disabled: bool,
    handler: Option<Handler>,
    inline: bool,
}

/// Create an outlined action with a stable ID and localized label.
pub fn button(id: impl Into<ElementId>, label: impl Into<SharedString>) -> Button {
    Button {
        id: id.into(),
        label: label.into(),
        content: Content::Label,
        variant: Variant::Outline,
        size: 12.,
        hit_size: 30.,
        color: None,
        hover_group: None,
        selected: false,
        disabled: false,
        handler: None,
        inline: false,
    }
}

/// Create a toolbar action with a localized tooltip and a 15px icon in a 28px target.
pub fn icon_button(
    id: impl Into<ElementId>,
    name: &'static str,
    label: impl Into<SharedString>,
) -> Button {
    Button {
        content: Content::Icon(name),
        variant: Variant::Ghost,
        size: 15.,
        hit_size: 28.,
        ..button(id, label)
    }
}

/// Create a 28×16 two-state control. Its owner supplies the next value on activation.
pub fn switch(id: impl Into<ElementId>, label: impl Into<SharedString>, checked: bool) -> Button {
    Button {
        content: Content::Switch(checked),
        variant: Variant::Ghost,
        hit_size: 16.,
        ..button(id, label)
    }
}

impl Button {
    /// Set the font or glyph size in pixels.
    pub fn size(mut self, size: f32) -> Self {
        self.size = size;
        self
    }

    /// Set the control height and, for an icon, the width in pixels.
    pub fn hit_size(mut self, size: f32) -> Self {
        self.hit_size = size;
        self
    }

    /// Override the default label or icon tint.
    pub fn color(mut self, color: Rgba) -> Self {
        self.color = Some(color);
        self
    }

    /// Reveal this action on parent hover or keyboard focus without resizing its row.
    pub fn reveal_on_hover(mut self, group: &'static str) -> Self {
        self.hover_group = Some(group);
        self
    }

    /// Outline the icon of an open pane independently of its pressed state.
    pub fn active(mut self, active: bool) -> Self {
        if matches!(self.content, Content::Icon(_)) {
            self.variant = if active {
                Variant::Outline
            } else {
                Variant::Ghost
            };
        }
        self
    }

    /// Keep the current selection visible when the pointer leaves.
    pub fn selected(mut self, selected: bool) -> Self {
        self.selected = selected;
        self
    }

    /// Emphasize the main action in a group.
    pub fn primary(mut self) -> Self {
        self.variant = match self.content {
            Content::Label => Variant::Primary,
            Content::Switch(_) => Variant::Ghost,
            Content::Icon(_) => Variant::PrimaryIcon(None),
        };
        self
    }

    /// Use a mode-specific fill for an enabled primary icon.
    pub fn primary_fill(mut self, fill: Rgba) -> Self {
        if matches!(self.content, Content::Icon(_)) {
            self.variant = Variant::PrimaryIcon(Some(fill));
        }
        self
    }

    /// Exclude unavailable actions from activation and focus traversal.
    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }

    /// Use the glyph width and parent height without a separate tooltip or button chrome.
    pub(crate) fn inline_icon(mut self) -> Self {
        self.inline = matches!(self.content, Content::Icon(_));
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

    fn take_handler(&mut self) -> Option<Handler> {
        self.handler.take().filter(|_| !self.disabled)
    }

    fn colors(&self, enabled: bool) -> (Rgba, Rgba) {
        let theme = Theme::current();

        let clear = transparent_black().into();
        if let Content::Switch(checked) = self.content {
            return if checked {
                (theme.accent, theme.on_accent)
            } else {
                (theme.line, theme.muted)
            };
        }
        let (fill, tint) = match (self.variant, enabled) {
            (Variant::PrimaryIcon(_), false) => (theme.raised, theme.disabled),
            (_, false) => (clear, theme.disabled),
            (Variant::PrimaryIcon(fill), true) => (fill.unwrap_or(theme.accent), theme.on_accent),
            (Variant::Primary, true) => (theme.accent, theme.on_accent),
            (_, true) if self.selected => (theme.raised, theme.strong),
            (Variant::Ghost, true) => (clear, theme.muted),
            (Variant::Outline, true) => (clear, theme.strong),
        };
        if self.disabled && matches!(self.content, Content::Icon(_)) {
            return (fill, theme.disabled);
        }
        (fill, self.color.unwrap_or(tint))
    }

    fn hover_colors(&self) -> (Rgba, Rgba) {
        let theme = Theme::current();
        let fill = if self.selected && matches!(self.content, Content::Icon(_)) {
            theme.raised
        } else {
            theme.hover
        };
        (fill, self.color.unwrap_or(theme.strong))
    }
}

impl RenderOnce for Button {
    fn render(mut self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let theme = Theme::current();

        let handler = self.take_handler();
        let (fill, tint) = self.colors(handler.is_some());
        let (hover_fill, hover_tint) = self.hover_colors();
        let control = row()
            .id(self.id)
            .flex_none()
            .justify_center()
            .h(px(self.hit_size))
            .bg(fill)
            .rounded(theme.control_radius)
            .border_1();
        let control = match self.content {
            Content::Label => control
                .border_color(theme.line)
                .text_size(px(self.size))
                .text_color(tint)
                .px_3()
                .whitespace_nowrap()
                .child(self.label),
            Content::Switch(checked) => control
                .border_color(transparent_black())
                .w(px(28.))
                .p(px(1.))
                .tooltip(tooltip(self.label))
                .when_else(checked, |s| s.justify_end(), |s| s.justify_start())
                .when(handler.is_none(), |s| s.opacity(0.5))
                .child(gpui::div().size(px(12.)).bg(tint)),
            Content::Icon(name) => control
                .border_color(if matches!(self.variant, Variant::Outline) {
                    theme.line
                } else {
                    transparent_black().into()
                })
                .when_else(
                    self.inline,
                    |button| button.border_0().w(px(self.size)).h_full(),
                    |button| button.w(px(self.hit_size)).tooltip(tooltip(self.label)),
                )
                .when(handler.is_some(), |s| s.group(ICON_GROUP))
                .child(status_icon_with(
                    "button-state",
                    name,
                    self.size,
                    tint,
                    |glyph| {
                        if handler.is_none() {
                            return glyph.into_any_element();
                        }
                        if matches!(self.variant, Variant::PrimaryIcon(_)) {
                            return glyph
                                .id("glyph")
                                .group_hover(ICON_GROUP, |s| {
                                    s.text_color(brightness(tint, PRIMARY_HOVER))
                                })
                                .group_active(ICON_GROUP, |s| {
                                    s.text_color(brightness(tint, PRIMARY_ACTIVE))
                                })
                                .into_any_element();
                        }
                        glyph
                            .group_hover(ICON_GROUP, |s| s.text_color(hover_tint))
                            .into_any_element()
                    },
                )),
        };
        let Some(handler) = handler else {
            return control;
        };

        let control = control
            .cursor_pointer()
            .tab_index(0)
            // Inline actions leave pointer focus with their owner until activation.
            .when(self.inline, |button| {
                button.on_mouse_down(gpui::MouseButton::Left, |_, window, _| {
                    window.prevent_default()
                })
            })
            .on_click(handler)
            .when_some(self.hover_group, |button, group| {
                button
                    .opacity(0.)
                    .group_hover(group, |style| style.opacity(1.))
            });
        let switch = matches!(self.content, Content::Switch(_));
        let focus = if switch || matches!(self.variant, Variant::Primary) {
            theme.strong
        } else {
            theme.accent
        };
        let control = control.focus(|s| s.opacity(1.).border_color(focus));
        if switch || self.inline {
            return control;
        }
        match self.variant {
            Variant::Primary => control
                .border_color(theme.accent)
                .hover(|s| s.bg(theme.accent_hover))
                .active(|s| s.bg(theme.strong).text_color(theme.ground)),
            Variant::PrimaryIcon(_) => control
                .hover(|s| s.bg(brightness(fill, PRIMARY_HOVER)))
                .active(|s| s.bg(brightness(fill, PRIMARY_ACTIVE))),
            Variant::Outline | Variant::Ghost => control
                .hover(|s| s.bg(hover_fill))
                .active(|s| s.bg(theme.raised)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_existing_control_follows_the_current_palette() {
        Theme::use_contrast_palettes();
        let previous = Theme::mode();
        Theme::set_mode("light");
        let button = button("submit", "Send").primary();
        assert_eq!(button.colors(true).0, Theme::light().accent);
        Theme::set_mode("dark");
        assert_eq!(button.colors(true).0, Theme::dark().accent);
        assert_eq!(button.colors(false).1, Theme::dark().disabled);
        Theme::set_mode(previous);
    }

    #[test]
    fn toolbar_selection_persists_on_hover_and_disabled_overrides_custom_color() {
        let theme = Theme::current();
        let control = icon_button("browser", "phone", "Viewport");
        assert_eq!((control.hit_size, control.size), (28., 15.));
        assert_eq!(control.colors(true).1, theme.muted);
        assert_eq!(control.hover_colors(), (theme.hover, theme.strong));
        let control = control.hit_size(30.).selected(true);
        assert_eq!((control.hit_size, control.size), (30., 15.));
        assert_eq!(control.hover_colors(), (theme.raised, theme.strong));
        let control = control.color(theme.accent).disabled(true);
        assert_eq!(
            control.colors(false),
            (transparent_black().into(), theme.disabled)
        );
    }

    #[test]
    fn open_pane_icon_has_a_border_without_a_pressed_fill() {
        let theme = Theme::current();
        let control = icon_button("pane", "phone", "Viewport").active(true);
        assert!(matches!(control.variant, Variant::Outline));
        assert_eq!(
            control.colors(true),
            (transparent_black().into(), theme.strong)
        );
        assert_eq!(control.hover_colors(), (theme.hover, theme.strong));
        assert_eq!(control.active(false).colors(true).1, theme.muted);
    }

    #[test]
    fn mode_specific_send_colors_apply_only_when_enabled() {
        let theme = Theme::current();
        let control = icon_button("send", "up", "Run")
            .primary_fill(theme.orange)
            .color(gpui::black().into());
        assert_eq!(control.colors(true), (theme.orange, gpui::black().into()));
        assert_eq!(
            control.disabled(true).colors(false),
            (theme.raised, theme.disabled)
        );
    }

    #[gpui::test]
    fn only_enabled_toolbar_icons_are_tab_stops(cx: &mut gpui::TestAppContext) {
        struct Toolbar;
        impl gpui::Render for Toolbar {
            fn render(&mut self, _: &mut Window, _: &mut gpui::Context<Self>) -> impl IntoElement {
                row()
                    .child(
                        icon_button("back", "arrow-left", "Back")
                            .disabled(true)
                            .on_click(|_, _, _| panic!("disabled action")),
                    )
                    .child(
                        row().debug_selector(|| "viewport-target".into()).child(
                            icon_button("viewport", "phone", "Viewport")
                                .selected(true)
                                .hit_size(30.)
                                .on_click(|_, _, _| {}),
                        ),
                    )
            }
        }

        let (_toolbar, cx) = cx.add_window_view(|_, _| Toolbar);
        cx.simulate_resize(gpui::size(px(200.), px(80.)));
        cx.run_until_parked();
        assert_eq!(
            cx.debug_bounds("viewport-target").unwrap().size,
            gpui::size(px(30.), px(30.))
        );
        cx.update(|window, cx| {
            window.focus_next();
            let focused = window.focused(cx).expect("enabled toolbar button");
            window.focus_next();
            assert!(focused.is_focused(window));
        });
    }

    #[test]
    fn disabled_controls_never_register_handlers() {
        Theme::set_mode("dark");
        let theme = Theme::current();
        for mut control in [
            button("text", "Copy"),
            icon_button("icon", "copy", "Copy"),
            switch("switch", "Copy", true),
        ] {
            assert!(control.take_handler().is_none());
            let mut control = control.on_click(|_, _, _| {});
            assert!(control.take_handler().is_some());
            let mut control = control.disabled(true).on_click(|_, _, _| {});
            assert!(control.take_handler().is_none());
            if matches!(control.content, Content::Switch(_)) {
                assert_eq!(control.colors(false), control.colors(true));
            } else {
                assert_eq!(control.colors(false).1, theme.disabled);
            }
        }
    }

    #[test]
    fn primary_and_selected_controls_keep_their_own_tints() {
        Theme::set_mode("light");
        let theme = Theme::current();
        let label = button("label", "Send");
        let icon = icon_button("icon", "up", "Send");
        assert_eq!(
            label.primary().colors(true),
            (theme.accent, theme.on_accent)
        );
        let icon = icon.selected(true);
        assert_eq!(icon.colors(true), (theme.raised, theme.strong));
        let icon = icon.primary();
        assert_eq!(icon.colors(true), (theme.accent, theme.on_accent));
        assert_eq!(icon.colors(false), (theme.raised, theme.disabled));
    }

    #[test]
    fn primary_brightness_clamps_each_channel_without_changing_alpha() {
        let color = Rgba {
            r: 1.,
            g: 0.5,
            b: 0.,
            a: 0.25,
        };
        assert_eq!(brightness(color, PRIMARY_HOVER), Rgba { g: 0.55, ..color });
        assert_eq!(
            brightness(color, PRIMARY_ACTIVE),
            Rgba {
                r: 0.95,
                g: 0.475,
                ..color
            }
        );
    }
}
