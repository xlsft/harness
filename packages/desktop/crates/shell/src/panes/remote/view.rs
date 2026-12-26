use super::{
    Form, Page, Remote,
    cloud::address,
    connect::{Action, Attempt, Phase},
    name,
};
use gpui::{Context, Div, Window, div, prelude::*, px};
use harness_links::browser_address;
use harness_locales::tt;
use harness_ui::{Theme, button, column, icon_button, mono, pane, row};

impl Render for Remote {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::current();

        if matches!(self.page, Page::Directory) {
            return self.directory(cx);
        }
        let mut body = pane::body("remote-action");
        let busy = self.write.loading();
        let mut actions = row().gap(px(6.)).flex_wrap().child(
            button("remote-cancel", tt("common.action.cancel"))
                .disabled(busy)
                .on_click(cx.listener(|this, _, _, cx| this.back(cx))),
        );
        match &self.page {
            Page::Add(form) => {
                body = body
                    .child(pane::section(tt("remote.form.add")))
                    .child(pane::field(
                        tt("remote.form.destination"),
                        form.destination.clone(),
                    ))
                    .child(pane::field(tt("common.field.name"), form.name.clone()))
                    .child(pane::field(tt("remote.form.port"), form.port.clone()))
                    .child(pane::field(
                        tt("remote.form.identity"),
                        form.identity.clone(),
                    ));
                actions = actions.child(
                    button("remote-save", tt("common.action.save"))
                        .primary()
                        .disabled(busy || !form.ready(cx))
                        .on_click(cx.listener(|this, _, _, cx| this.submit(cx))),
                );
            }
            Page::Remove(_, confirmation) => {
                body = body
                    .child(
                        div()
                            .text_color(theme.warn)
                            .child(tt("remote.form.warning")),
                    )
                    .child(confirmation.field());
                actions = actions.child(
                    button("remote-remove", tt("common.action.remove"))
                        .color(theme.bad)
                        .disabled(busy || !confirmation.valid(cx))
                        .on_click(cx.listener(|this, _, _, cx| this.submit(cx))),
                );
            }
            Page::Connect(attempt) => body = body.child(attempt.review(cx)),
            Page::Directory => unreachable!(),
        }
        let error = self.error.as_deref().or_else(|| self.write.error());
        pane::frame().child(
            body.when_some(error, |body, error| {
                body.child(pane::error(error.to_owned()))
            })
            .when(busy, |body| body.child(pane::loading()))
            .child(actions),
        )
    }
}

impl Remote {
    fn directory(&self, cx: &mut Context<Self>) -> Div {
        let active = self.ctx.active_host(cx);
        let search = self.search.read(cx).value().trim().to_lowercase();
        let body = pane::body("environments")
            .when_some(self.error.clone(), |body, error| {
                body.child(pane::error(error))
            })
            .child(pane::setting(
                tt("host.label.local"),
                button(
                    "remote-local",
                    if active.is_none() {
                        tt("common.status.connected")
                    } else {
                        tt("common.action.select")
                    },
                )
                .disabled(active.is_none())
                .on_click(cx.listener(|this, _, _, cx| this.enter(None, cx))),
            ));
        let ssh = self.host_list(&search, active.as_deref(), cx);
        let cloud = self.cloud_list(&search, active.as_deref(), cx);
        let body = if self.ctx.section.as_deref() == Some("cloud") {
            body.child(cloud).child(ssh)
        } else {
            body.child(ssh).child(cloud)
        };
        pane::frame()
            .child(
                pane::toolbar()
                    .child(div().flex_1().min_w_0().child(self.search.clone()))
                    .child(
                        icon_button("remote-refresh", "refresh", tt("common.action.refresh"))
                            .disabled(self.hosts.loading())
                            .on_click(cx.listener(|this, _, _, cx| {
                                this.refresh(cx);
                                this.watch(cx);
                            })),
                    ),
            )
            .child(body)
    }

    fn host_list(&self, search: &str, active: Option<&str>, cx: &mut Context<Self>) -> Div {
        let theme = Theme::current();

        let mut body = column().flex_none().gap(px(6.)).child(
            pane::section(tt("remote.hosts")).justify_between().child(
                icon_button("remote-add", "plus", tt("remote.form.add")).on_click(cx.listener(
                    |this, _, window, cx| {
                        this.error = None;
                        this.page = Page::Add(Form::new(window, cx));
                        cx.notify();
                    },
                )),
            ),
        );
        if let Some(error) = self.hosts.error() {
            body = body.child(pane::retry(
                error.to_owned(),
                cx.listener(|this, _, _, cx| this.refresh(cx)),
            ));
        }
        if self.hosts.loading() {
            body = body.child(pane::loading());
        }
        if let Some(list) = self.hosts.data() {
            let mut empty = true;
            for (index, host) in list.hosts.iter().enumerate() {
                if !matches(search, name(host), &host.destination) {
                    continue;
                }
                empty = false;
                let id = host.id.clone();
                let detail = if host.port == 0 {
                    host.destination.clone()
                } else {
                    format!("{}:{}", host.destination, host.port)
                };
                let selected = active == Some(id.as_str());
                let item = Self::item(name(host), detail, id.clone(), selected, true, cx);
                body = body.child(item.when(!selected, |item| {
                    item.child(
                        icon_button(
                            ("remote-delete", index),
                            "trash",
                            tt("common.action.remove"),
                        )
                        .color(theme.bad)
                        .on_click(cx.listener(
                            move |this, _, window, cx| this.review_removal(&id, window, cx),
                        )),
                    )
                }));
            }
            if empty {
                body = body.child(div().text_color(theme.muted).child(if search.is_empty() {
                    tt("remote.hosts.empty")
                } else {
                    tt("remote.search.empty")
                }));
            }
        }
        body
    }

    fn cloud_list(&self, search: &str, active: Option<&str>, cx: &mut Context<Self>) -> Div {
        let theme = Theme::current();

        let mut body = column()
            .flex_none()
            .gap(px(6.))
            .child(pane::section(tt("remote.cloud")));
        if let Some(error) = &self.cloud.error {
            body = body.child(pane::retry(
                error.clone(),
                cx.listener(|this, _, _, cx| this.watch(cx)),
            ));
        } else if let Some(list) = &self.cloud.list {
            let mut empty = true;
            for machine in list.instances.iter().filter(|item| item.can_use) {
                let domain = address(machine);
                if !matches(search, &machine.name, &domain) {
                    continue;
                }
                empty = false;
                let id = format!("cloud:{}", machine.id);
                let selected = active == Some(id.as_str());
                body = body.child(Self::item(
                    &machine.name,
                    domain,
                    id,
                    selected,
                    machine.state() == harness_wire::harness::cloud::v1::InstanceState::Running,
                    cx,
                ));
            }
            if empty {
                body = body.child(div().text_color(theme.muted).child(if search.is_empty() {
                    tt("remote.cloud.empty")
                } else {
                    tt("remote.search.empty")
                }));
            }
        } else {
            body = body.child(pane::loading());
        }
        body
    }

    fn item(
        title: &str,
        detail: String,
        id: String,
        selected: bool,
        available: bool,
        cx: &mut Context<Self>,
    ) -> Div {
        let label = if selected {
            tt("common.status.connected")
        } else if available {
            tt("remote.connect")
        } else {
            tt("common.status.unavailable")
        };
        row()
            .flex_none()
            .gap(px(6.))
            .child(pane::caption(title.to_owned(), detail))
            .child(
                button(gpui::SharedString::from(format!("remote-{id}")), label)
                    .disabled(selected || !available)
                    .on_click(cx.listener(move |this, _, _, cx| this.connect(id.clone(), cx))),
            )
    }
}

fn matches(search: &str, label: &str, address: &str) -> bool {
    search.is_empty()
        || label.to_lowercase().contains(search)
        || address.to_lowercase().contains(search)
}

impl Attempt {
    fn review(&self, cx: &mut Context<Remote>) -> Div {
        let theme = Theme::current();

        let body = column()
            .flex_none()
            .gap(px(8.))
            .child(pane::section(self.title.clone()));
        match &self.phase {
            Phase::Pending => body.child(pane::loading()),
            Phase::Trust(check) => body
                .child(div().text_color(theme.warn).child(tt("remote.key.new")))
                .child(div().font_family(mono(cx)).child(check.fingerprint.clone()))
                .child(
                    row().child(
                        button("remote-trust", tt("remote.key.trust"))
                            .primary()
                            .on_click(
                                cx.listener(|this, _, _, cx| this.proceed(Action::Trust, cx)),
                            ),
                    ),
                ),
            Phase::Changed | Phase::ConfirmForget => {
                let label = if matches!(self.phase, Phase::ConfirmForget) {
                    tt("remote.key.recheck")
                } else {
                    tt("remote.key.forget")
                };
                body.child(div().text_color(theme.bad).child(tt("remote.key.changed")))
                    .child(row().child(
                        button("remote-forget", label).color(theme.bad).on_click(
                            cx.listener(|this, _, _, cx| this.proceed(Action::Forget, cx)),
                        ),
                    ))
            }
            Phase::Progress(message, code) => {
                body.child(div().child(message.clone()))
                    .when_some(code.as_ref(), |body, code| {
                        let url = code.verification_uri.clone();
                        body.child(tt("auth.device.codePrompt"))
                            .child(div().font_family(mono(cx)).child(code.user_code.clone()))
                            .child(div().text_color(theme.muted).child(url.clone()))
                            .child(
                                row().child(
                                    button("remote-signin", tt("common.action.openInBrowser"))
                                        .disabled(!browser_address(&url))
                                        .on_click(move |_, _, cx| cx.open_url(&url)),
                                ),
                            )
                    })
            }
            Phase::Failed(error) => body.child(pane::retry(
                error.clone(),
                cx.listener(|this, _, _, cx| this.proceed(Action::Check, cx)),
            )),
        }
    }
}
