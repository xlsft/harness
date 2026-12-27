use super::Browser;
use gpui::{Context, Div, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{
    LoaderSize, Theme, column, icon, icon_button, loading_mark, menu, menu_item, pane, row, tooltip,
};
use harness_wire::harness::agent::v1::{BrowserTab, browser_viewport::Preset};
use serde_json::json;
use std::{fmt::Write, net::IpAddr};

pub(super) fn destination(input: &str) -> String {
    let value = input.trim();
    let authority = value.split(['/', '?', '#']).next().unwrap_or_default();
    let host = authority
        .rsplit_once(':')
        .filter(|(_, port)| !port.is_empty() && port.bytes().all(|c| c.is_ascii_digit()))
        .map_or(authority, |(host, _)| host);
    if value.is_empty()
        || (authority == host
            && value.split_once(':').is_some_and(|(scheme, _)| {
                scheme.starts_with(|c: char| c.is_ascii_alphabetic())
                    && scheme
                        .bytes()
                        .all(|c| c.is_ascii_alphanumeric() || b"+.-".contains(&c))
            }))
    {
        return value.to_owned();
    }
    if host.eq_ignore_ascii_case("localhost")
        || host.to_ascii_lowercase().ends_with(".localhost")
        || host.trim_matches(['[', ']']).parse::<IpAddr>().is_ok()
    {
        return format!("http://{value}");
    }
    if value.contains(char::is_whitespace) || (host == authority && !value.contains('.')) {
        let mut url = String::from("https://duckduckgo.com/?q=");
        for byte in value.bytes() {
            if byte.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&byte) {
                url.push(char::from(byte));
            } else {
                write!(url, "%{byte:02X}").expect("writing to a string");
            }
        }
        return url;
    }
    format!("https://{value}")
}

fn tab_letter(title: &str, url: &str) -> String {
    let text = if title.is_empty() {
        url.split_once("://")
            .map_or(url, |(_, host)| host.strip_prefix("www.").unwrap_or(host))
    } else {
        title
    };
    text.chars().next().unwrap_or('·').to_uppercase().collect()
}

impl Browser {
    fn tab_command(&mut self, command: &pane::TabCommand<String>, cx: &mut Context<Self>) {
        let Some(state) = self.state.as_ref().filter(|_| !self.busy()) else {
            return;
        };
        match command {
            pane::TabCommand::Pin(id, pinned) => {
                if state.tabs.iter().any(|tab| &tab.tab_id == id) {
                    self.tabs.set_pinned(id.clone(), *pinned);
                    cx.notify();
                }
            }
            pane::TabCommand::Duplicate(id) => {
                if let Some(tab) = state.tabs.iter().find(|tab| &tab.tab_id == id) {
                    self.send(json!({"type":"newTab","url":tab.url}), cx);
                }
            }
            pane::TabCommand::Close(ids) => {
                for id in ids {
                    let Some(state) = self.state.as_ref() else {
                        break;
                    };
                    if !state.tabs.iter().any(|tab| &tab.tab_id == id)
                        || (ids.len() > 1 && self.tabs.pinned(id))
                    {
                        continue;
                    }
                    if state.tabs.len() == 1 {
                        self.stop(cx);
                        break;
                    }
                    if !self.send(json!({"type":"closeTab","tab":id}), cx) {
                        break;
                    }
                }
            }
        }
    }

    fn tab_item(
        &self,
        tab: &BrowserTab,
        index: usize,
        ordered: &[String],
        cx: &Context<Self>,
    ) -> harness_ui::Menu {
        let theme = Theme::current();

        let title = if !tab.title.is_empty() {
            &tab.title
        } else if !tab.url.is_empty() && tab.url != "about:blank" {
            &tab.url
        } else {
            tt("browser.tab.untitled")
        };
        let id = tab.tab_id.clone();
        let selected = self.tab().is_some_and(|current| current.tab_id == id);
        let close = pane::TabCommand::Close(vec![id.clone()]);
        let target = id.clone();
        let leading = if tab.loading {
            loading_mark(("browser-progress", index), LoaderSize::Inline).into_any_element()
        } else {
            row()
                .size(px(14.))
                .flex_none()
                .justify_center()
                .bg(theme.raised)
                .text_size(px(9.))
                .text_color(theme.strong)
                .child(tab_letter(&tab.title, &tab.url))
                .into_any_element()
        };
        let tab = pane::workspace_tab(
            ("browser-tab", index),
            self.tabs.label(&id, title),
            selected,
            Some(leading),
        )
        .when(tab.console_errors > 0, |item| {
            item.child(
                div()
                    .text_color(theme.bad)
                    .child(tab.console_errors.to_string()),
            )
        });
        let tab = self.tabs.activate(
            tab,
            id,
            ordered,
            cx,
            cx.listener(|this, id, _, cx| {
                this.send(json!({"type":"switchTab","tab":id}), cx);
            }),
        );
        let tab = pane::closable_tab(
            tab,
            selected,
            self.busy(),
            cx.listener(move |this, _, _, cx| this.tab_command(&close, cx)),
        );
        self.tabs
            .menu(
                gpui::SharedString::from(format!("browser-menu-{target}")),
                tab,
                target,
                ordered,
                cx.listener(|this, command, _, cx| this.tab_command(command, cx)),
            )
            .disabled(self.busy())
    }

    pub(super) fn navigation(&mut self, cx: &Context<Self>) -> Div {
        let theme = Theme::current();

        let state = self.state.as_ref();
        let recording = state.is_some_and(|state| state.recording);
        let real_chrome = state.is_some_and(|state| state.real_chrome);
        let tab = self.tab();
        let busy = self.busy();
        let url = tab.map_or_else(String::new, |tab| tab.url.clone());
        let no_address = url.is_empty();
        let controls = [
            (
                "arrow-left",
                tt("common.action.back"),
                "back",
                tab.is_some_and(|tab| tab.can_go_back),
            ),
            (
                "arrow-right",
                tt("common.action.forward"),
                "forward",
                tab.is_some_and(|tab| tab.can_go_forward),
            ),
            if tab.is_some_and(|tab| tab.loading) {
                ("close", tt("common.action.stop"), "stop", true)
            } else {
                (
                    "reload",
                    tt("browser.navigation.reload"),
                    "reload",
                    tab.is_some(),
                )
            },
        ];
        let viewport_disabled = busy || state.is_none() || real_chrome;
        let viewport = menu(
            "viewport",
            row()
                .id("browser-viewport-trigger")
                .size(px(30.))
                .justify_center()
                .tooltip(tooltip(tt("browser.viewport.title")))
                .child(icon(
                    "phone",
                    15.,
                    if viewport_disabled {
                        theme.disabled
                    } else {
                        theme.muted
                    },
                )),
        )
        .disabled(viewport_disabled)
        .items(
            [
                (Preset::Custom, tt("browser.viewport.fit")),
                (Preset::Tablet, tt("browser.viewport.tablet")),
                (Preset::Mobile, tt("browser.viewport.phone")),
            ]
            .map(|(preset, label)| {
                menu_item(label)
                    .selected(self.viewport.preset() == preset)
                    .on_click(cx.listener(move |this, _, _, cx| this.pick_viewport(preset, cx)))
            }),
        );
        let settings = pane::workspace_menu("browser-settings", tt("browser.settings.title"))
            .disabled(busy || state.is_none())
            .item(
                menu_item(tt("browser.address.copy"))
                    .disabled(no_address)
                    .on_click(move |_, _, cx| {
                        cx.write_to_clipboard(gpui::ClipboardItem::new_string(url.clone()));
                    }),
            )
            .item(
                menu_item(if state.is_some_and(|state| state.taken_over) {
                    tt("browser.control.release")
                } else {
                    tt("browser.control.acquire")
                })
                .on_click(cx.listener(|this, _, _, cx| {
                    let on = this.state.as_ref().is_some_and(|state| !state.taken_over);
                    this.send(json!({"type":"takeover","on":on}), cx);
                })),
            )
            .items((!real_chrome).then(|| {
                menu_item(tt("browser.action.devTools"))
                    .selected(self.inspector.is_some())
                    .disabled(!self.can_inspect())
                    .on_click(cx.listener(|this, _, _, cx| this.inspect(cx)))
            }))
            .item(
                menu_item(tt("browser.action.clearData"))
                    .danger()
                    .disabled(state.is_none() || real_chrome)
                    .on_click(cx.listener(|this, _, window, cx| {
                        this.confirmation = Some(super::Confirmation::new(
                            tt("pane.browser.title").into(),
                            window,
                            cx,
                        ));
                        cx.notify();
                    })),
            )
            .separator()
            .item(
                menu_item(tt("browser.session.stop"))
                    .danger()
                    .confirm(tt("browser.session.confirmStop"))
                    .on_click(cx.listener(|this, _, _, cx| this.stop(cx))),
            );
        let mut header = pane::workspace_header(None);
        if let Some(state) = state {
            let ordered = self
                .tabs
                .order(state.tabs.iter().map(|tab| tab.tab_id.clone()));
            let selected = self.tab().map(|tab| tab.tab_id.clone());
            let scroll = self.tabs.reveal(&ordered, selected.as_ref());
            let tabs = ordered.iter().enumerate().filter_map(|(index, id)| {
                let tab = state.tabs.iter().find(|tab| &tab.tab_id == id)?;
                Some(self.tab_item(tab, index, &ordered, cx))
            });
            header = header.strip(pane::workspace_strip(
                "browser-tabs",
                &scroll,
                tabs,
                tt("browser.tab.create"),
                busy,
                cx.listener(|this, _, _, cx| {
                    this.send(json!({"type":"newTab"}), cx);
                }),
            ));
        }
        let header = header
            .when(busy, |view| {
                view.child(loading_mark("browser-save", LoaderSize::Inline))
            })
            .child(settings);
        column()
            .flex_none()
            .min_w_0()
            .child(
                self.ctx
                    .workspace_header(crate::panes::Pane::Browser, header, cx),
            )
            .child(
                pane::toolbar()
                    .debug_selector(|| "browser-toolbar".into())
                    .gap(px(4.))
                    .children(controls.map(|(glyph, label, command, enabled)| {
                        icon_button(command, glyph, label)
                            .hit_size(30.)
                            .disabled(!enabled || busy)
                            .on_click(cx.listener(move |this, _, _, cx| {
                                this.send(json!({"type":command}), cx);
                            }))
                    }))
                    .child(
                        div()
                            .debug_selector(|| "browser-address".into())
                            .flex_1()
                            .min_w_0()
                            .when_else(
                                state.is_some(),
                                |field| field.child(self.address.clone()),
                                |field| field.child(self.address.read(cx).disabled_view(cx)),
                            ),
                    )
                    .child(
                        icon_button(
                            "record-browser",
                            "play",
                            if recording {
                                tt("browser.record.stop")
                            } else {
                                tt("browser.record.start")
                            },
                        )
                        .hit_size(30.)
                        .disabled(busy || state.is_none_or(|state| !state.running))
                        .selected(recording)
                        .on_click(cx.listener(|this, _, _, cx| this.record(cx))),
                    )
                    .child(viewport),
            )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn page_initial_prefers_the_title_then_the_host() {
        assert_eq!(tab_letter("ёж", "https://example.org"), "Ё");
        assert_eq!(tab_letter("", "https://www.example.org"), "E");
        assert_eq!(tab_letter("", ""), "·");
    }

    #[test]
    fn search_and_loopback_match_the_browser_address_bar() {
        for (input, want) in [
            ("  ", ""),
            ("dev.localhost:8080/x", "http://dev.localhost:8080/x"),
            ("127.0.0.1:3000", "http://127.0.0.1:3000"),
            ("[::1]:9000", "http://[::1]:9000"),
            ("example.org", "https://example.org"),
            ("foo:8080", "https://foo:8080"),
            ("https://example.org/x", "https://example.org/x"),
            (
                "café & tea",
                "https://duckduckgo.com/?q=caf%C3%A9%20%26%20tea",
            ),
        ] {
            assert_eq!(destination(input), want);
        }
    }
}

#[cfg(test)]
#[path = "test/fixtures/tabs.rs"]
mod tabs;
