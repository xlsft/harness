use gpui::{Context, Div, FontWeight, Hsla, div, hsla, prelude::*, px, white};
use harness_locales::tt;
use harness_ui::{MenuAnchor, Theme, icon, icon_button, menu, menu_item, row, tooltip};

use crate::{Command, Shell, panes::Pane};

// Keep the same letter avatar as modules/ui/utils/avatarColor.ts, including UTF-16 hashing.
fn avatar_color(seed: &str) -> Hsla {
    let mut hash = seed
        .trim()
        .to_lowercase()
        .encode_utf16()
        .fold(0x811c9dc5, |h, unit| {
            (h ^ u32::from(unit)).wrapping_mul(0x01000193)
        });
    hash = (hash ^ (hash >> 16)).wrapping_mul(0x85ebca6b);
    hash = (hash ^ (hash >> 13)).wrapping_mul(0xc2b2ae35);
    hash ^= hash >> 16;
    hsla((hash % 12) as f32 / 12., 0.52, 0.42, 1.)
}

impl Shell {
    pub(super) fn account(&self, cx: &mut Context<Self>) -> Div {
        let theme = Theme::current();

        let email = self
            .profile
            .as_deref()
            .map_or("", |profile| &profile.user_email);
        let name = email
            .split('@')
            .next()
            .filter(|s| !s.is_empty())
            .unwrap_or(tt("settings.account.title"));
        let initial = name
            .chars()
            .next()
            .unwrap_or('?')
            .to_uppercase()
            .to_string();
        let trigger = row()
            .debug_selector(|| "account-trigger".into())
            .h(px(28.))
            .min_w_0()
            .gap(px(8.))
            .child(
                row()
                    .size(px(22.))
                    .flex_none()
                    .justify_center()
                    .rounded(px(4.))
                    .bg(avatar_color(email))
                    .text_size(px(10.))
                    .font_weight(FontWeight::BOLD)
                    .text_color(white())
                    .child(initial),
            )
            .child(
                div()
                    .truncate()
                    .text_size(px(12.))
                    .text_color(theme.strong)
                    .child(name.to_owned()),
            )
            .child(icon("down", 11., theme.muted));
        let destination = |label: &'static str,
                           glyph: &'static str,
                           selector: &'static str,
                           section: Option<&'static str>| {
            menu_item(label)
                .icon(glyph)
                .debug_id(selector)
                .disabled(!self.pane_available(Pane::Settings))
                .on_click(cx.listener(move |this, _, window, cx| {
                    this.open_settings(section.map(str::to_owned), window, cx);
                }))
        };
        let account = menu("account", trigger)
            .anchor(MenuAnchor::TopLeft)
            .item(menu_item(name.to_owned()).description(email.to_owned()))
            .separator()
            .item(destination(
                tt("settings.account.title"),
                "lock",
                "account-profile",
                Some("account"),
            ))
            .item(destination(
                tt("settings.usage.title"),
                "chart",
                "account-usage",
                Some("usage"),
            ))
            .item(
                destination(
                    tt("pane.settings.title"),
                    "settings",
                    "account-settings",
                    None,
                )
                .value(if cfg!(target_os = "macos") {
                    "⌘,"
                } else {
                    "Ctrl+,"
                }),
            )
            .separator()
            .item(destination(
                tt("settings.about.title"),
                "info",
                "account-about",
                Some("about"),
            ))
            .separator()
            .item(
                menu_item(tt("account.signOut"))
                    .debug_id("account-logout")
                    .icon("arrow-left")
                    .danger()
                    .confirm(tt("account.signOutConfirm"))
                    .disabled(self.busy())
                    .on_click(cx.listener(|this, _, _, cx| {
                        this.navigate(Command::Logout, cx);
                    })),
            );
        let mut version = tt("common.label.server").to_owned();
        if let Some(profile) = self
            .profile
            .as_deref()
            .filter(|info| !info.server_version.is_empty())
        {
            version.push_str(" · v");
            version.push_str(&profile.server_version);
        }
        let server = menu(
            "server",
            row()
                .id("server-icon")
                .size(px(28.))
                .justify_center()
                .tooltip(tooltip(tt("common.label.server")))
                .child(icon("server", 15., theme.muted)),
        )
        .anchor(MenuAnchor::TopRight)
        .disabled(self.busy())
        .item(menu_item(version))
        .item(
            menu_item(tt("common.action.refresh"))
                .icon("refresh")
                .on_click(cx.listener(|this, _, _, cx| {
                    this.navigate(Command::Retry, cx);
                })),
        );
        row()
            .debug_selector(|| "sidebar-account".into())
            .h(px(46.))
            .flex_none()
            .border_t_1()
            .border_color(theme.line)
            .px(px(14.))
            .gap(px(9.))
            .child(account)
            .child(div().flex_1())
            .child(server)
            .child(
                icon_button("settings", "settings", tt("pane.settings.title"))
                    .selected(self.panes.active() == Some(Pane::Settings))
                    .on_click(
                        cx.listener(|this, _, window, cx| this.open_settings(None, window, cx)),
                    ),
            )
    }
}
