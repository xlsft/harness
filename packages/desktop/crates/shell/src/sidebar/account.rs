use gpui::{Context, Div, FontWeight, Hsla, div, hsla, prelude::*, px, white};
use gpui::{Entity, Subscription, Window};
use harness_actions::RecentAccount;
use harness_input::{Placeholder, Submit, TextInput};
use harness_locales::tt;
use harness_ui::{MenuAnchor, Theme, icon, icon_button, menu, menu_item, row, tooltip};

use crate::{Command, Shell};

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

fn avatar(name: &str, email: &str) -> Div {
    let initial = name
        .chars()
        .next()
        .unwrap_or('?')
        .to_uppercase()
        .to_string();
    row()
        .size(px(22.))
        .flex_none()
        .justify_center()
        .rounded(px(4.))
        .bg(avatar_color(email))
        .text_size(px(10.))
        .font_weight(FontWeight::BOLD)
        .text_color(white())
        .child(initial)
}

pub(super) struct Accounts {
    recent: Vec<RecentAccount>,
    form: Option<ServerForm>,
}

struct ServerForm {
    input: Entity<TextInput>,
    _submit: Subscription,
}

fn host(server: &str) -> &str {
    let address = server
        .split_once("://")
        .map_or(server, |(_, address)| address);
    address.split('/').next().unwrap_or(address)
}

fn alias(account: &RecentAccount) -> Option<&str> {
    account
        .alias
        .as_deref()
        .filter(|value| !value.trim().is_empty())
}

fn server_name(account: &RecentAccount) -> &str {
    alias(account).unwrap_or_else(|| host(&account.server))
}

fn labels(account: &RecentAccount) -> (&str, String) {
    if let Some(alias) = alias(account) {
        return (alias, account.email.clone());
    }
    let server = host(&account.server);
    if account.name.is_empty() {
        (&account.email, server.to_owned())
    } else {
        (&account.name, format!("{} · {server}", account.email))
    }
}

impl Shell {
    pub(crate) fn active_account(&self) -> Option<&RecentAccount> {
        self.sidebar.accounts.as_ref()?.recent.first()
    }

    pub(crate) fn set_accounts(
        &mut self,
        recent: Vec<RecentAccount>,
        managed: bool,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let form = (!managed).then(|| {
            let input = cx.new(|cx| {
                TextInput::single_line(
                    Placeholder::Localized(|| tt("account.server.another")),
                    window,
                    cx,
                )
                .filled()
            });
            let submit = cx.subscribe(&input, |this, field, _: &Submit, cx| {
                let address = field.read(cx).value().trim();
                if !address.is_empty()
                    && this
                        .sidebar
                        .accounts
                        .as_ref()
                        .and_then(|list| list.form.as_ref())
                        .is_some_and(|form| form.input == field)
                {
                    this.navigate(Command::SwitchAccount(address.to_owned()), cx);
                }
            });
            ServerForm {
                input,
                _submit: submit,
            }
        });
        self.sidebar.accounts = Some(Accounts { recent, form });
    }

    pub(super) fn account(&self, cx: &mut Context<Self>) -> Div {
        let theme = Theme::current();

        let accounts = self.sidebar.accounts.as_ref();
        let active = self.active_account();
        let email = active
            .map(|account| account.email.as_str())
            .unwrap_or_else(|| {
                self.profile
                    .as_deref()
                    .map_or("", |profile| profile.user_email.as_str())
            });
        let name = active
            .map(|account| account.name.as_str())
            .filter(|name| !name.is_empty())
            .or_else(|| email.split('@').next())
            .filter(|s| !s.is_empty())
            .unwrap_or(tt("settings.account.title"));
        let trigger = row()
            .debug_selector(|| "account-trigger".into())
            .h(px(28.))
            .min_w_0()
            .gap(px(8.))
            .child(avatar(name, email))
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
        let header = active.map_or(version, |account| server_name(account).to_owned());
        let mut server = menu(
            "server",
            row()
                .id("server-icon")
                .debug_selector(|| "server-trigger".into())
                .size(px(28.))
                .justify_center()
                .tooltip(tooltip(header.clone()))
                .child(icon("server", 15., theme.muted)),
        )
        .anchor(MenuAnchor::TopRight)
        .disabled(self.busy())
        .width(280.)
        .item(menu_item(header));
        if let Some(account) = active.filter(|item| harness_links::browser_address(&item.server)) {
            let url = account.server.clone();
            server = server.item(
                menu_item(tt("common.action.openInBrowser"))
                    .debug_id("account-open-server")
                    .icon("arrow-up-right")
                    .on_click(cx.listener(move |_, _, _, cx| cx.open_url(&url))),
            );
        } else {
            server = server.item(
                menu_item(tt("common.action.refresh"))
                    .icon("refresh")
                    .on_click(cx.listener(|this, _, _, cx| {
                        this.navigate(Command::Retry, cx);
                    })),
            );
        }
        if let Some(accounts) = accounts
            && let Some(form) = &accounts.form
        {
            let input = form.input.clone();
            server = server.footer(input.clone()).on_open(move |_, window, cx| {
                input.update(cx, |field, cx| field.set_value("", window, cx));
            });
            if !accounts.recent.is_empty() {
                server = server.separator();
            }
            for (index, account) in accounts.recent.iter().enumerate() {
                let (title, subtitle) = labels(account);
                let target = account.server.clone();
                let email = account.email.clone();
                let seed = email.clone();
                server = server.item(
                    menu_item(title.to_owned())
                        .leading(move |title| avatar(title, &seed))
                        .description(subtitle)
                        .selected(index == 0)
                        .disabled(index == 0)
                        .on_click(cx.listener(move |this, _, _, cx| {
                            if index != 0
                                && this
                                    .sidebar
                                    .accounts
                                    .as_ref()
                                    .filter(|list| list.form.is_some())
                                    .and_then(|list| list.recent.get(index))
                                    .is_some_and(|entry| {
                                        entry.server == target && entry.email == email
                                    })
                            {
                                this.navigate(Command::SwitchAccount(target.clone()), cx);
                            }
                        })),
                );
            }
        }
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
                    .selected(self.settings.is_some())
                    .on_click(
                        cx.listener(|this, _, window, cx| this.open_settings(None, window, cx)),
                    ),
            )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn branding_falls_back_to_authority_and_keeps_the_account_distinguishable() {
        let mut account = RecentAccount {
            server: "https://team.test:1234/dashboard".into(),
            alias: Some("Studio".into()),
            name: "Example".into(),
            email: "user@team.test".into(),
        };
        assert_eq!(server_name(&account), "Studio");
        assert_eq!(labels(&account), ("Studio", "user@team.test".to_owned()));
        account.alias = Some(String::new());
        assert_eq!(server_name(&account), "team.test:1234");
        assert_eq!(
            labels(&account),
            ("Example", "user@team.test · team.test:1234".to_owned())
        );
        account.name.clear();
        assert_eq!(
            labels(&account),
            ("user@team.test", "team.test:1234".to_owned())
        );
    }
}
