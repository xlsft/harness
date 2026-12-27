use super::Browser;
use gpui::{Context, Div, div, prelude::*, px};
use harness_input::Key;
use harness_locales::tt;
use harness_ui::{
    LoaderSize, Theme, column, icon_button, loading_mark, menu_item, pane, row, status_icon,
};
use harness_wire::harness::agent::v1::{BrowserTab, browser_viewport::Preset};
use serde_json::json;
use std::{
    collections::{HashMap, HashSet},
    fmt::Write,
    net::Ipv6Addr,
};

// The address bar classifies literals before the browser validates them. Even
// a padded IPv4 address or incomplete bracketed IP must not become a search.
fn ip_literal(host: &str) -> bool {
    if let Some(inner) = host.strip_prefix('[').and_then(|s| s.strip_suffix(']')) {
        return !inner.is_empty()
            && (inner.bytes().all(|c| c.is_ascii_hexdigit() || c == b':')
                || inner.parse::<Ipv6Addr>().is_ok());
    }
    let mut parts = host.split('.');
    (0..4).all(|_| {
        parts
            .next()
            .is_some_and(|part| !part.is_empty() && part.bytes().all(|c| c.is_ascii_digit()))
    }) && parts.next().is_none()
}

fn destination(input: &str) -> String {
    let value = input.trim_matches(|c: char| c.is_whitespace() || c == '\u{feff}');
    let authority = value.split(['/', '?', '#']).next().unwrap_or_default();
    // Preserve a bare IPv6 host as an address, including a private path or query.
    if authority.contains(':') && authority.parse::<Ipv6Addr>().is_ok() {
        return format!("http://[{authority}]{}", &value[authority.len()..]);
    }
    let host = authority
        .rsplit_once(':')
        .filter(|(_, port)| !port.is_empty() && port.bytes().all(|c| c.is_ascii_digit()))
        .map_or(authority, |(host, _)| host);
    // Only a hostname followed by a decimal port overrides a scheme.
    let host_port = host != authority
        && !host.is_empty()
        && host
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'.'));
    if value.is_empty()
        || (!host_port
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
        || ip_literal(host)
    {
        return format!("http://{value}");
    }
    if value.contains(char::is_whitespace) || (!host_port && !value.contains('.')) {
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
            .filter(|(scheme, _)| {
                !scheme.is_empty()
                    && scheme
                        .bytes()
                        .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_')
            })
            .map_or(url, |(_, host)| host.strip_prefix("www.").unwrap_or(host))
    } else {
        title
    };
    text.chars().next().unwrap_or('·').to_uppercase().collect()
}

fn tab_label(tabs: &pane::TabMenu<String>, tab: &BrowserTab) -> pane::TabLabel {
    let title = if !tab.title.is_empty() {
        &tab.title
    } else if !tab.url.is_empty() {
        &tab.url
    } else {
        tt("browser.tab.untitled")
    };
    pane::TabLabel {
        text: tabs.label(&tab.tab_id, title).into(),
        hint: tab.url.clone().into(),
    }
}

// Frame paints re-enter ancestor renders. Reuse the strip unless browser state
// or the strip's own geometry, interactions or animations change.
pub(super) struct Strip {
    browser: gpui::WeakEntity<Browser>,
    _watch: gpui::Subscription,
}

impl Strip {
    pub(super) fn new(cx: &mut Context<Browser>) -> gpui::Entity<Self> {
        let browser = cx.entity();
        cx.new(|cx| Self {
            browser: browser.downgrade(),
            _watch: cx.observe(&browser, |_, _, cx| cx.notify()),
        })
    }
}

impl Render for Strip {
    fn render(&mut self, _: &mut gpui::Window, cx: &mut Context<Self>) -> impl IntoElement {
        self.browser
            .update(cx, |browser, cx| browser.tab_strip(cx))
            .unwrap_or_else(|_| div())
    }
}

impl Browser {
    fn address_key(&mut self, action: &Key, window: &mut gpui::Window, cx: &mut Context<Self>) {
        // The single-line address submits on Enter even when Shift is held.
        if !matches!(action, Key::Submit | Key::Newline) {
            return;
        }
        cx.stop_propagation();
        let field = self.address.read(cx);
        if field.composing() {
            return;
        }
        let url = destination(field.value());
        if !url.is_empty() && self.send(json!({"type":"navigate","url":url}), cx) {
            self.focus.focus(window);
        }
    }

    fn tab_strip(&mut self, cx: &Context<Self>) -> Div {
        let Some(state) = self.state.as_ref() else {
            return div();
        };
        let ordered = self
            .tabs
            .order(state.tabs.iter().map(|tab| tab.tab_id.clone()));
        let selected = Self::selected_tab(state).map(|tab| &tab.tab_id);
        let scroll = self.tabs.reveal(&ordered, selected);
        let menus = self.tabs.menus(&ordered);
        let by_id: HashMap<_, _> = state.tabs.iter().map(|tab| (&tab.tab_id, tab)).collect();
        let tabs = ordered.iter().enumerate().map(|(index, id)| {
            self.tab_item(by_id[id], index, &ordered, &menus, selected == Some(id), cx)
        });
        pane::workspace_strip(
            "browser-tabs",
            &scroll,
            tabs,
            tt("browser.tab.create"),
            self.busy(),
            cx.listener(|this, _, _, cx| {
                this.send(json!({"type":"newTab"}), cx);
            }),
        )
        .w_full()
    }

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
            pane::TabCommand::Close(ids) if ids.len() > 1 => {
                self.backlog.closing = ids.iter().cloned().collect();
                self.flush_group(cx);
            }
            pane::TabCommand::Close(ids) => {
                let Some(id) = ids
                    .first()
                    .filter(|id| state.tabs.iter().any(|tab| &tab.tab_id == *id))
                else {
                    return;
                };
                if state.tabs.len() == 1 {
                    self.stop(cx);
                } else {
                    self.close_tab(id, cx);
                }
            }
        }
    }

    fn close_tab(&mut self, id: &str, cx: &mut Context<Self>) -> bool {
        if !self.send(json!({"type":"closeTab","tab":id}), cx) {
            return false;
        }
        self.tab_closing(id);
        true
    }

    pub(super) fn flush_group(&mut self, cx: &mut Context<Self>) {
        if self.backlog.closing.is_empty() {
            return;
        }
        let Some(input) = self.input.as_ref().filter(|input| !input.is_closed()) else {
            self.backlog.closing.clear();
            self.report_input_failure(cx);
            return;
        };
        let reserved = self.held_keys() + usize::from(self.pointer_captured());
        let slots = input
            .capacity()
            .unwrap_or(usize::MAX)
            .saturating_sub(input.len() + reserved);
        if slots == 0 || !self.backlog.is_empty() {
            self.schedule_input(cx);
            return;
        }
        let Some(state) = self.state.as_ref().filter(|state| state.tabs.len() > 1) else {
            self.backlog.closing.clear();
            return;
        };
        let mut live: HashSet<_> = state.tabs.iter().map(|tab| tab.tab_id.as_str()).collect();
        self.backlog
            .closing
            .retain(|id| !self.tabs.pinned(id) && live.remove(id.as_str()));
        if live.is_empty() {
            self.backlog.closing.clear();
            return;
        }
        // Closing the active page retires its surface and cancels pending input.
        if let Some(active) = Self::selected_tab(state)
            && let Some(index) = self
                .backlog
                .closing
                .iter()
                .position(|id| *id == active.tab_id)
            && let Some(id) = self.backlog.closing.remove(index)
        {
            self.backlog.closing.push_back(id);
        }
        for _ in 0..slots {
            let Some(id) = self.backlog.closing.pop_front() else {
                return;
            };
            if !self.close_tab(&id, cx) {
                self.backlog.closing.clear();
                return;
            }
        }
        if !self.backlog.closing.is_empty() {
            self.schedule_input(cx);
        }
    }

    fn tab_item(
        &self,
        tab: &BrowserTab,
        index: usize,
        ordered: &[String],
        menus: &pane::TabMenus<'_, String>,
        selected: bool,
        cx: &Context<Self>,
    ) -> harness_ui::Menu {
        let theme = Theme::current();

        let id = tab.tab_id.clone();
        let close = pane::TabCommand::Close(vec![id.clone()]);
        let target = id.clone();
        let leading = if tab.loading {
            status_icon(("browser-progress", index), "loading", 13., theme.accent)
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
            tab_label(&self.tabs, tab),
            selected,
            Some(leading),
        )
        .when(tab.console_errors > 0, |item| {
            item.child(pane::tab_status(
                div()
                    .text_color(theme.bad)
                    .child(tab.console_errors.to_string()),
                harness_locales::format_tt("browser.tab.consoleErrors", &[&tab.console_errors]),
            ))
        });
        let browser = cx.weak_entity();
        let tab = self.tabs.activate_with_cursor(
            tab,
            id,
            ordered,
            cx,
            move |order, cx| {
                let view = browser.upgrade()?;
                let desired = view.read(cx).switching.as_ref()?.desired();
                order.iter().position(|id| id == desired)
            },
            cx.listener(|this, id, _, cx| {
                this.send(json!({"type":"switchTab","tab":id}), cx);
            }),
        );
        let tab = self.tabs.closable(
            tab,
            selected,
            self.busy(),
            cx.listener(move |this, event: &gpui::ClickEvent, _, cx| {
                // Arrow keys move the keyboard cursor before the server publishes selection.
                if selected
                    && matches!(event, gpui::ClickEvent::Keyboard(_))
                    && let Some(pending) = &this.switching
                {
                    let command = pane::TabCommand::Close(vec![pending.desired().to_owned()]);
                    this.tab_command(&command, cx);
                } else {
                    this.tab_command(&close, cx);
                }
            }),
        );
        menus
            .menu(
                gpui::SharedString::from(format!("browser-menu-{target}")),
                tab,
                target,
                cx.listener(|this, command, _, cx| this.tab_command(command, cx)),
            )
            .disabled(self.busy())
    }

    pub(super) fn viewport_controls(&self, cx: &Context<Self>) -> Div {
        let theme = Theme::current();
        let presets = [
            ("viewport-fit", Preset::Custom, tt("browser.viewport.fit")),
            (
                "viewport-tablet",
                Preset::Tablet,
                tt("browser.viewport.tablet"),
            ),
            (
                "viewport-phone",
                Preset::Mobile,
                tt("browser.viewport.phone"),
            ),
        ];
        row()
            .debug_selector(|| "browser-viewport-bar".into())
            .flex_none()
            .min_w_0()
            .justify_center()
            .gap(px(4.))
            .border_b_1()
            .border_color(theme.line)
            .px(px(12.))
            .py(px(5.))
            .text_size(px(11.5))
            .text_color(theme.muted)
            .children(presets.map(|(id, preset, label)| {
                pane::filter_tab(id, label, self.viewport.preset() == preset)
                    .debug_selector(|| id.into())
                    .flex_none()
                    .tab_stop(true)
                    .rounded(theme.control_radius)
                    .border_color(gpui::transparent_black())
                    .px(px(7.))
                    .py(px(0.))
                    .text_size(px(11.))
                    // Match the 30pt viewport row measured in Tauri. GPUI rounds
                    // 17.6 up, which otherwise shifts the browser image down by 1pt.
                    .line_height(px(17.))
                    .on_click(cx.listener(move |this, _, _, cx| this.pick_viewport(preset, cx)))
            }))
            .when_some(self.surface.dimensions(), |bar, size| {
                let mut label = div()
                    .debug_selector(|| format!("viewport-size-{}x{}", size.width, size.height))
                    .ml(px(8.))
                    .line_height(px(17.25))
                    .whitespace_nowrap()
                    .child(format!("{} × {}", size.width, size.height));
                label.text_style().get_or_insert_default().font_features =
                    Some(gpui::FontFeatures(vec![("tnum".into(), 1)].into()));
                bar.child(label)
            })
    }

    pub(super) fn navigation(&mut self, cx: &Context<Self>) -> Div {
        let state = self.state.as_ref();
        let recording = state.is_some_and(|state| state.recording);
        let real_chrome = state.is_some_and(|state| state.real_chrome);
        let tab = state.and_then(Self::selected_tab);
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
        let viewport = icon_button(
            "browser-viewport-trigger",
            "phone",
            tt("browser.viewport.title"),
        )
        .hit_size(30.)
        .selected(self.viewport_bar)
        .disabled(busy || state.is_none() || real_chrome)
        .on_click(cx.listener(|this, _, _, cx| {
            this.viewport_bar = !this.viewport_bar;
            cx.notify();
        }));
        let settings = pane::workspace_menu("browser-settings", tt("browser.settings.title"))
            .on_open(cx.listener(|this, _, window, cx| {
                this.settings_focus = window.focused(cx).map(|focus| focus.downgrade());
            }))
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
                    .disabled(!self.can_inspect())
                    .on_click(cx.listener(|this, _, window, cx| this.inspect(window, cx)))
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
        if state.is_some() {
            header = header.strip(
                gpui::AnyView::from(self.strip.clone())
                    .cached(gpui::StyleRefinement::default().h_full().min_w_0().flex_1()),
            );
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
                                |field| {
                                    field
                                        .capture_action(cx.listener(Self::address_key))
                                        .child(self.address.clone())
                                },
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
                        .disabled(self.recording_target().is_none())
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
    fn pinned_browser_tab_keeps_the_original_address_on_hover() {
        let mut tabs = pane::TabMenu::<String>::default();
        let mut tab = BrowserTab {
            tab_id: "a".into(),
            ..Default::default()
        };
        assert_eq!(
            tab_label(&tabs, &tab).text.as_str(),
            tt("browser.tab.untitled")
        );
        tab.url = "about:blank".into();
        assert_eq!(tab_label(&tabs, &tab).text.as_str(), "about:blank");
        tab.title = "Example".into();
        tab.url = "https://example.org/path".into();
        tabs.set_pinned(tab.tab_id.clone(), true);
        let label = tab_label(&tabs, &tab);
        assert_eq!(label.text.as_str(), "• Example");
        assert_eq!(label.hint.as_str(), tab.url);
    }

    #[test]
    fn page_initial_prefers_the_title_then_the_host() {
        assert_eq!(tab_letter("ёж", "https://example.org"), "Ё");
        assert_eq!(tab_letter("", "https://www.example.org"), "E");
        assert_eq!(tab_letter("", "about:blank"), "A");
        assert_eq!(tab_letter("", "chrome-extension://example.org"), "C");
        assert_eq!(tab_letter("", ""), "·");
    }

    #[test]
    fn search_and_loopback_match_the_browser_address_bar() {
        for (input, want) in [
            ("  ", ""),
            ("dev.localhost:8080/x", "http://dev.localhost:8080/x"),
            ("127.0.0.1:3000", "http://127.0.0.1:3000"),
            ("[::1]:9000", "http://[::1]:9000"),
            ("127.0.0.01:8080", "http://127.0.0.01:8080"),
            ("::1", "http://[::1]"),
            ("127.000.0.1:8080/a b", "http://127.000.0.1:8080/a b"),
            ("999.1.2.3", "http://999.1.2.3"),
            ("1.2.3", "https://1.2.3"),
            ("1..2.3", "https://1..2.3"),
            ("1.2.3.4.5", "https://1.2.3.4.5"),
            ("[abcd:]:42/x", "http://[abcd:]:42/x"),
            ("[FE80::1]/a b", "http://[FE80::1]/a b"),
            ("[::ffff:127.0.0.1]", "http://[::ffff:127.0.0.1]"),
            ("::1/private?q=test", "http://[::1]/private?q=test"),
            ("\u{feff}localhost:3000/a b", "http://localhost:3000/a b"),
            ("https://127.0.0.1/a b", "https://127.0.0.1/a b"),
            ("example.org", "https://example.org"),
            ("foo:8080", "https://foo:8080"),
            ("dev-1:4000?q=тест", "https://dev-1:4000?q=тест"),
            ("about:blank", "about:blank"),
            ("file:///tmp/test.html", "file:///tmp/test.html"),
            ("custom+app:123", "custom+app:123"),
            ("urn:example:123", "urn:example:123"),
            (
                "время:15",
                "https://duckduckgo.com/?q=%D0%B2%D1%80%D0%B5%D0%BC%D1%8F%3A15",
            ),
            ("user_name:42", "https://duckduckgo.com/?q=user_name%3A42"),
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
pub(super) mod tabs;
