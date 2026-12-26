use super::*;
use choices::Field;
use harness_ui::{icon, icon_button, list_action, list_row};
use harness_workspace::size::Precision;

impl Speech {
    pub(super) fn current(&self) -> Option<&SpeechProvider> {
        self.providers()
            .find(|p| self.selected.as_ref() == Some(&p.id))
    }

    fn connected(&self, p: &SpeechProvider) -> bool {
        p.id == "macos-say"
            || p.api_key_set
            || p.available
            || self.models(&p.id).any(|m| {
                m.installed
                    || m.downloading
                    || self
                        .downloads
                        .get(&m.id)
                        .is_some_and(|d| d.operation.loading())
            })
    }

    fn close(&mut self, cx: &mut Context<Self>) {
        if self.change.loading() {
            return;
        }
        self.form = None;
        self.change.clear();
        if self.selected.take().is_none() {
            self.adding = false;
        }
        cx.notify();
    }

    fn directory(&self, theme: Theme, cx: &Context<Self>) -> Div {
        let mut list = column().flex_none().gap(px(6.));
        let mut add = false;
        let mut count = 0;
        for (index, p) in self.providers().enumerate() {
            let connected = self.connected(p);
            if !connected && p.location() != Location::Local && !self.admin(p) {
                continue;
            }
            add |= !connected;
            if self.adding == connected {
                continue;
            }
            count += 1;
            let id = p.id.clone();
            let scope = if p.id == "macos-say" {
                tt("speech.scope.builtIn")
            } else if p.location() == Location::Local {
                tt("speech.scope.device")
            } else {
                tt("speech.scope.global")
            };
            let glyph = if self.kind == Kind::Stt {
                "mic"
            } else {
                "speaker"
            };
            let active = self.active().is_some_and(|active| active.id == p.id);
            list = list.child(
                list_action(list_row(("provider", index), theme), theme)
                    .h(px(46.))
                    .child(icon(glyph, 14., theme.muted))
                    .child(pane::caption(p.display_name.clone(), scope, theme))
                    .when(active, |row| {
                        row.child(
                            div()
                                .text_color(theme.ok)
                                .child(tt("speech.providers.active")),
                        )
                    })
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.selected = Some(id.clone());
                        cx.notify();
                    })),
            );
        }
        if count == 0 {
            list = list.child(
                div()
                    .text_color(theme.muted)
                    .child(tt("speech.providers.empty")),
            );
        }
        let mut title = pane::section(
            if self.adding {
                tt("speech.providers.add")
            } else {
                tt("workspace.pane.providers")
            },
            theme,
        )
        .justify_between();
        if !self.adding && add {
            title = title.child(
                button("add-provider", tt("speech.providers.add"), theme).on_click(cx.listener(
                    |this, _, _, cx| {
                        this.adding = true;
                        cx.notify();
                    },
                )),
            );
        }
        column().flex_none().child(title).child(list)
    }

    fn details(&self, p: &SpeechProvider, theme: Theme, cx: &Context<Self>) -> Div {
        let mut body = column()
            .flex_none()
            .gap(px(8.))
            .child(pane::section(p.display_name.clone(), theme))
            .child(div().child(p.description.clone()));
        if let Some(form) = &self.form {
            return body.child(form.controls(
                self.change.loading() || self.providers.loading() || self.models.loading(),
                theme,
                cx,
            ));
        }
        if !p.available && !p.unavailable_reason.is_empty() {
            body = body.child(
                div()
                    .text_color(theme.muted)
                    .child(p.unavailable_reason.clone()),
            );
        }
        if harness_links::browser_address(&p.docs_url) {
            let url = p.docs_url.clone();
            body = body.child(
                row().child(
                    button("speech-docs", tt("speech.providers.docs"), theme)
                        .on_click(move |_, _, cx| cx.open_url(&url)),
                ),
            );
        }
        if self.admin(p) {
            if p.api_key_set && !p.api_key_hint.is_empty() {
                body = body.child(
                    div()
                        .text_color(theme.muted)
                        .child(format_tt("speech.keys.hint", &[&p.api_key_hint])),
                );
            }
            let label = if p.api_key_set {
                tt("speech.keys.remove")
            } else {
                tt("speech.keys.set")
            };
            body = body.child(
                row().child(
                    button("provider-key", label, theme)
                        .on_click(cx.listener(|this, _, window, cx| this.edit_key(window, cx))),
                ),
            );
        }
        if p.location() != Location::Local {
            return body;
        }
        if p.available
            && let Some(settings) = self.settings.data()
        {
            let current = if self.kind == Kind::Stt {
                settings.device_stt.as_ref().map(|s| &s.provider_id)
            } else {
                settings.device_tts.as_ref().map(|s| &s.provider_id)
            };
            let enabled = current == Some(&p.id);
            let id = if enabled { String::new() } else { p.id.clone() };
            let label = tt("speech.providers.useLocally");
            body = body.child(pane::setting(
                label,
                pane::switch("use-local", label, enabled, theme)
                    .disabled(self.settings.loading())
                    .on_click(
                        cx.listener(move |this, _, _, cx| this.select(Field::Device, &id, cx)),
                    ),
                theme,
            ));
        }
        for (index, model) in self.models(&p.id).enumerate() {
            let id = model.id.clone();
            let mut parts = vec![Precision::Compact.format(model.size_bytes.max(0) as u64)];
            if !model.languages.is_empty() {
                parts.push(model.languages[..model.languages.len().min(4)].join(", "));
            }
            if !model.description.is_empty() {
                parts.push(model.description.clone());
            }
            let mut name = model.display_name.clone();
            if model.recommended {
                name.push_str(&format!(" · {}", tt("speech.models.recommended")));
            }
            let mut line = row()
                .gap(px(6.))
                .child(pane::caption(name, parts.join(" · "), theme));
            let progress = self.downloads.get(&id);
            if let Some(item) = progress.filter(|item| item.operation.loading()) {
                line = line.child(harness_ui::download_progress(item.percent, theme));
            } else if model.installed {
                line = line.child(
                    button(("delete", index), tt("common.action.delete"), theme)
                        .disabled(model.downloading)
                        .on_click(
                            cx.listener(move |this, _, window, cx| this.delete(&id, window, cx)),
                        ),
                );
            } else if model.unsupported {
                line = line.child(
                    div()
                        .text_color(theme.muted)
                        .child(tt("speech.models.unsupported")),
                );
            } else {
                line = line.child(
                    button(("download", index), tt("common.action.download"), theme)
                        .on_click(cx.listener(move |this, _, _, cx| this.download(&id, cx))),
                );
            }
            body = body.child(line);
            if let Some(message) = progress.and_then(|item| item.operation.error()) {
                body = body.child(div().text_color(theme.bad).child(message.to_owned()));
            }
        }
        body
    }
}

impl Render for Speech {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::from_appearance(window.appearance());
        let mut toolbar = pane::toolbar(theme);
        if self.adding || self.selected.is_some() {
            toolbar = toolbar.child(
                button("back", tt("common.action.back"), theme)
                    .disabled(self.change.loading())
                    .on_click(cx.listener(|this, _, _, cx| this.close(cx))),
            );
        } else {
            for (kind, label) in [
                (Kind::Stt, tt("speech.dictation.title")),
                (Kind::Tts, tt("speech.readAloud.title")),
            ] {
                toolbar = toolbar.child(
                    pane::tab(
                        ("speech-tab", kind as usize),
                        label,
                        self.kind == kind,
                        theme,
                    )
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.kind = kind;
                        this.discover(cx);
                        cx.notify();
                    })),
                );
            }
            toolbar = toolbar.child(
                icon_button("reload", "refresh", tt("common.action.refresh"), theme)
                    .disabled(self.settings.loading())
                    .on_click(cx.listener(|this, _, _, cx| this.load(cx))),
            );
        }
        let mut body = pane::body("speech", theme).text_size(px(12.));
        if let Some(message) = self
            .settings
            .error()
            .or_else(|| self.providers.error())
            .or_else(|| self.models.error())
        {
            body = body.child(pane::retry(
                message.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.load(cx)),
            ));
        }
        if let Some(message) = self.change.error() {
            body = body.child(div().text_color(theme.bad).child(message.to_owned()));
        }
        if let Some(list) = self.providers.data()
            && !list.server_error.is_empty()
        {
            body = body.child(div().text_color(theme.muted).child(format_tt(
                "speech.providers.serverError",
                &[&list.server_error],
            )));
        }
        if let Some(provider) = self.current() {
            body = body.child(self.details(provider, theme, cx));
        } else if self.providers.loading() && self.providers.data().is_none() {
            body = body.child(pane::loading(theme));
        } else {
            let description = if self.kind == Kind::Stt {
                tt("speech.dictation.description")
            } else {
                tt("speech.readAloud.description")
            };
            body = body
                .child(div().text_color(theme.muted).child(description))
                .child(self.directory(theme, cx));
            if !self.adding
                && let Some(settings) = self.settings.data()
            {
                body = body.child(self.defaults(settings, theme, cx));
            }
        }
        pane::frame(theme).child(toolbar).child(body)
    }
}
