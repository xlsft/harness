use gpui::{Context, Div, FontWeight, Hsla, div, hsla, prelude::*, px, white};
use harness_locales::tt;
use harness_ui::{Theme, column, icon, icon_button, row};

use super::{interactive, item};
use crate::{Command, Shell};

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Menu {
    Account,
    ConfirmLogout,
    Server,
}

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
    fn account_menu(&self, menu: Menu, theme: Theme, cx: &mut Context<Self>) -> Div {
        let panel = column()
            .bg(theme.surface)
            .p_1()
            .border_t_1()
            .border_color(theme.line);
        let profile = self.profile.as_deref();
        if menu == Menu::Server {
            let mut label = tt("Server").to_owned();
            if let Some(profile) = profile.filter(|info| !info.server_version.is_empty()) {
                label.push_str(" · v");
                label.push_str(&profile.server_version);
            }
            return panel.child(item("version", theme).child(label)).child(
                item("refresh", theme).child(tt("Refresh")).map(|item| {
                    if self.busy() {
                        return item.text_color(theme.disabled);
                    }
                    interactive(item, theme).on_click(cx.listener(|this, _, _, cx| {
                        if this.navigate(Command::Retry, cx) {
                            this.sidebar.menu = None;
                        }
                    }))
                }),
            );
        }
        let label = if menu == Menu::ConfirmLogout {
            tt("Sign out? Click again")
        } else {
            tt("Sign out")
        };
        panel
            .when_some(
                profile.filter(|info| !info.user_email.is_empty()),
                |panel, profile| {
                    panel.child(
                        item("email", theme)
                            .child(div().truncate().child(profile.user_email.clone())),
                    )
                },
            )
            .child(item("logout", theme).child(label).map(|item| {
                if self.busy() {
                    return item.text_color(theme.disabled);
                }
                interactive(item, theme)
                    .text_color(theme.bad)
                    .on_click(cx.listener(|this, _, _, cx| {
                        if this.sidebar.menu == Some(Menu::ConfirmLogout) {
                            if this.navigate(Command::Logout, cx) {
                                this.sidebar.menu = None;
                            }
                        } else {
                            this.sidebar.menu = Some(Menu::ConfirmLogout);
                        }
                        cx.notify();
                    }))
            }))
    }

    pub(super) fn account(&self, theme: Theme, cx: &mut Context<Self>) -> Div {
        let email = self
            .profile
            .as_deref()
            .map_or("", |profile| &profile.user_email);
        let name = email
            .split('@')
            .next()
            .filter(|s| !s.is_empty())
            .unwrap_or(tt("Account"));
        let initial = name
            .chars()
            .next()
            .unwrap_or('?')
            .to_uppercase()
            .to_string();
        let account = interactive(
            row()
                .id("account")
                .h(px(28.))
                .min_w_0()
                .gap(px(8.))
                .rounded(px(6.)),
            theme,
        )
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
        .child(icon("down", 11., theme.muted))
        .on_click(cx.listener(|this, _, _, cx| {
            this.sidebar.menu = match this.sidebar.menu {
                Some(Menu::Account | Menu::ConfirmLogout) => None,
                _ => Some(Menu::Account),
            };
            cx.notify();
        }));
        column()
            .flex_none()
            .when_some(self.sidebar.menu, |view, menu| {
                view.child(self.account_menu(menu, theme, cx))
                    .on_mouse_down_out(cx.listener(|this, _, _, cx| {
                        this.sidebar.menu = None;
                        cx.notify();
                    }))
            })
            .child(
                row()
                    .debug_selector(|| "sidebar-account".into())
                    .h(px(46.))
                    .border_t_1()
                    .border_color(theme.line)
                    .px(px(14.))
                    .gap(px(9.))
                    .child(account)
                    .child(div().flex_1())
                    .child(
                        icon_button("server", "server", tt("Server"), theme)
                            .selected(self.sidebar.menu == Some(Menu::Server))
                            .disabled(self.busy())
                            .on_click(cx.listener(|this, _, _, cx| {
                                this.sidebar.menu = (this.sidebar.menu != Some(Menu::Server))
                                    .then_some(Menu::Server);
                                cx.notify();
                            })),
                    )
                    .child(
                        icon_button(
                            "settings",
                            "settings",
                            tt("Settings are not available in this build."),
                            theme,
                        )
                        .disabled(true),
                    ),
            )
    }
}
