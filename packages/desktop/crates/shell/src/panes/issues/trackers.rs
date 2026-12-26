//! Tracker credentials stay in their selected storage scope. Provider capabilities own the form.

mod actions;
mod form;

use super::{PaneContext, Resource};
use form::Editor;
use gpui::{AnyView, App, Context, Div, Render, Window, div, prelude::*, px};
use harness_input::Confirmation;
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, button, column, icon_button, pane, row};
use harness_wire::harness::{
    agent::v1 as agent,
    auth::v1::{GetMeRequest, user::Role},
    library::v1::{
        self as library, TrackerAuthMethod, TrackerCapabilities, TrackerConnection,
        TrackerConnectionInput, TrackerConnectionScope,
    },
};

enum Directory {
    Device(agent::ListLocalTrackerConnectionsResponse),
    Server(library::ListTrackerConnectionsResponse, bool),
}

impl Directory {
    fn entries(&self) -> (&[TrackerCapabilities], &[TrackerConnection]) {
        match self {
            Self::Device(list) => (&list.providers, &list.connections),
            Self::Server(list, _) => (&list.providers, &list.connections),
        }
    }

    fn editable(&self) -> bool {
        matches!(self, Self::Device(_) | Self::Server(_, true))
    }
}

struct Trackers {
    ctx: PaneContext,
    scope: TrackerConnectionScope,
    directory: Resource<Directory>,
    change: Resource<String>,
    editor: Option<Editor>,
    removal: Option<(String, Confirmation)>,
    authorizing: bool,
    hosts: Resource<harness_wire::harness::vcs::v1::ListConnectionsResponse>,
}

pub(super) fn open(ctx: PaneContext, _: &mut Window, cx: &mut App) -> AnyView {
    cx.new(|cx| {
        let mut view = Trackers {
            ctx,
            scope: TrackerConnectionScope::Device,
            directory: Resource::default(),
            change: Resource::default(),
            editor: None,
            removal: None,
            authorizing: false,
            hosts: Resource::default(),
        };
        view.load(cx);
        view
    })
    .into()
}

impl Trackers {
    fn load(&mut self, cx: &mut Context<Self>) {
        let service = self.ctx.service.clone();
        let scope = self.scope;
        self.directory
            .load(cx, |this| &mut this.directory, async move {
                if scope == TrackerConnectionScope::Device {
                    return service
                        .list_local_tracker_connections(Default::default())
                        .await
                        .map(Directory::Device);
                }
                let list = service.list_tracker_connections(Default::default()).await?;
                // Missing account information leaves server connections read-only.
                let admin = service
                    .get_me(GetMeRequest {})
                    .await
                    .ok()
                    .and_then(|r| r.user)
                    .is_some_and(|user| user.role() == Role::Admin);
                Ok(Directory::Server(list, admin))
            });
    }

    fn reset(&mut self, cx: &mut Context<Self>) {
        self.hosts.clear();
        self.editor = None;
        self.removal = None;
        self.change.clear();
        self.authorizing = false;
        cx.notify();
    }

    fn edit(
        &mut self,
        provider: &TrackerCapabilities,
        saved: Option<&TrackerConnection>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        self.reset(cx);
        if self.scope == TrackerConnectionScope::Admin
            && provider
                .option_fields
                .iter()
                .any(|field| field.key == form::HOST_KEY)
        {
            let service = self.ctx.service.clone();
            self.hosts.load(cx, |this| &mut this.hosts, async move {
                service.list_vcs_connections(Default::default()).await
            });
        }
        self.editor = Some(Editor::new(provider, saved, self.scope, window, cx));
    }

    fn entry(
        &self,
        index: usize,
        entry: &TrackerConnection,
        provider: Option<&TrackerCapabilities>,
        editable: bool,
        theme: Theme,
        cx: &Context<Self>,
    ) -> Div {
        let status = if !entry.enabled {
            tt("common.status.disabled")
        } else if !entry.last_error.is_empty() {
            &entry.last_error
        } else if entry.healthy {
            tt("common.status.working")
        } else {
            tt("trackers.status.untested")
        };
        let mut card = column().gap(px(5.)).child(pane::caption(
            entry.name.clone(),
            [entry.provider.as_str(), &entry.base_url, status]
                .into_iter()
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join(" · "),
            theme,
        ));
        if !editable {
            return card;
        }
        let busy = self.change.loading();
        let id = entry.id.clone();
        let target = entry.name.clone();
        let mut controls = row().flex_wrap().gap(px(6.));
        if let Some(provider) = provider {
            let saved = entry.clone();
            let capability = provider.clone();
            let mut update = actions::input(entry);
            update.enabled = !entry.enabled;
            let key = entry.id.clone();
            controls = controls
                .child(
                    pane::switch(
                        ("tracker-enabled", index),
                        tt("common.status.enabled"),
                        entry.enabled,
                        theme,
                    )
                    .disabled(busy)
                    .on_click(cx.listener(move |this, _, _, cx| this.save(update.clone(), cx))),
                )
                .child(
                    button(("tracker-edit", index), tt("common.action.edit"), theme)
                        .disabled(busy)
                        .on_click(cx.listener(move |this, _, window, cx| {
                            this.edit(&capability, Some(&saved), window, cx)
                        })),
                )
                .child(
                    button(("tracker-test", index), tt("trackers.action.test"), theme)
                        .disabled(busy)
                        .on_click(
                            cx.listener(move |this, _, _, cx| this.test(key.clone(), None, cx)),
                        ),
                );
            if entry.auth() == TrackerAuthMethod::Oauth {
                let key = entry.id.clone();
                controls = controls.child(
                    button(("tracker-login", index), tt("account.action.signIn"), theme)
                        .disabled(busy)
                        .on_click(
                            cx.listener(move |this, _, _, cx| this.authorize(key.clone(), cx)),
                        ),
                );
            }
        }
        card = card.child(
            controls.child(
                button(("tracker-remove", index), tt("common.action.remove"), theme)
                    .disabled(busy)
                    .on_click(cx.listener(move |this, _, window, cx| {
                        this.reset(cx);
                        this.removal =
                            Some((id.clone(), Confirmation::new(target.clone(), window, cx)));
                    })),
            ),
        );
        card
    }
}

impl Render for Trackers {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::from_appearance(window.appearance());
        let busy = self.change.loading();
        let mut frame = pane::frame(theme);
        if self.editor.is_none() && self.removal.is_none() {
            let mut tabs = pane::toolbar(theme);
            for (scope, label) in [
                (TrackerConnectionScope::Device, tt("trackers.scope.device")),
                (TrackerConnectionScope::Admin, tt("common.label.server")),
            ] {
                tabs = tabs.child(
                    pane::tab(
                        ("tracker-scope", scope as usize),
                        label,
                        scope == self.scope,
                        theme,
                    )
                    .on_click(cx.listener(move |this, _, _, cx| {
                        if this.scope != scope && !this.change.loading() {
                            this.reset(cx);
                            this.scope = scope;
                            this.load(cx);
                        }
                    })),
                );
            }
            frame = frame.child(
                tabs.child(
                    icon_button(
                        "trackers-refresh",
                        "refresh",
                        tt("common.action.refresh"),
                        theme,
                    )
                    .disabled(busy || self.directory.loading())
                    .on_click(cx.listener(|this, _, _, cx| {
                        this.reset(cx);
                        this.load(cx)
                    })),
                ),
            );
        }
        if let Some(error) = self.directory.error() {
            return frame.child(pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.load(cx)),
            ));
        }
        let Some(directory) = self.directory.data() else {
            return frame.child(pane::loading(theme));
        };
        let mut body = pane::body("trackers-body", theme);
        if busy {
            body = body.child(pane::loading(theme));
            if self.authorizing {
                body = body.child(
                    button("tracker-stop", tt("common.action.cancel"), theme)
                        .on_click(cx.listener(|this, _, _, cx| this.reset(cx))),
                );
            }
        }
        if let Some(error) = self.change.error() {
            body = body.child(pane::error(error.to_owned(), theme));
        }
        if let Some(note) = self.change.data().filter(|s| !s.is_empty()) {
            body = body.child(div().child(note.clone()));
        }
        if let Some((_, confirm)) = &self.removal {
            return frame.child(
                body.child(
                    div()
                        .text_color(theme.warn)
                        .child(tt("trackers.remove.warning")),
                )
                .child(confirm.field(theme))
                .child(
                    row()
                        .gap(px(6.))
                        .child(
                            button("tracker-cancel", tt("common.action.cancel"), theme)
                                .disabled(busy)
                                .on_click(cx.listener(|this, _, _, cx| this.reset(cx))),
                        )
                        .child(
                            button("tracker-delete", tt("common.action.remove"), theme)
                                .disabled(busy || !confirm.valid(cx))
                                .on_click(cx.listener(|this, _, _, cx| this.remove(cx))),
                        ),
                ),
            );
        }
        if let Some(editor) = &self.editor {
            return frame.child(body.when(!busy, |body| {
                body.when(self.hosts.loading(), |body| {
                    body.child(pane::loading(theme))
                })
                .child(editor.render(self.hosts.data(), theme, cx))
            }));
        }
        let (providers, entries) = directory.entries();
        body = body.child(div().text_color(theme.muted).child(match directory {
            Directory::Device(_) => tt("trackers.scope.localHint"),
            Directory::Server(_, true) => tt("trackers.scope.adminHint"),
            Directory::Server(_, false) => tt("trackers.scope.readOnly"),
        }));
        for (index, entry) in entries.iter().enumerate() {
            let provider = providers.iter().find(|p| p.provider == entry.provider);
            body = body.child(self.entry(index, entry, provider, directory.editable(), theme, cx));
        }
        if entries.is_empty() {
            body = body.child(div().child(tt("trackers.status.empty")));
        }
        if directory.editable() && !providers.is_empty() {
            body = body.child(pane::section(tt("common.action.add"), theme));
            for (index, provider) in providers.iter().enumerate() {
                let provider = provider.clone();
                body = body.child(
                    button(("tracker-add", index), provider.display_name.clone(), theme)
                        .disabled(busy)
                        .on_click(cx.listener(move |this, _, window, cx| {
                            this.edit(&provider, None, window, cx)
                        })),
                );
            }
        }
        frame.child(body)
    }
}
