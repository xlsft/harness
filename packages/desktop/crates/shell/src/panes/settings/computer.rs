//! Device-local permissions and browser grants never enter synchronized preferences.
mod chrome;
#[cfg(test)]
#[path = "computer/test/fixtures/flow.rs"]
mod flow;
mod permissions;
mod profile;

use super::{PaneContext, Resource};
use gpui::{AnyView, App, Context, Render, Window, prelude::*, px};
use harness_locales::tt;
use harness_ui::{Theme, menu_item, pane};
use harness_wire::harness::agent::v1::{
    ComputerUseStatus, GetComputerUseStatusRequest, GetRealChromeResponse,
    ListComputerUseAppsRequest, ListComputerUseAppsResponse, RequestComputerUsePermissionRequest,
    SetComputerUseEnabledRequest, SetComputerUseProfileRequest,
};

pub(super) fn open(ctx: PaneContext, window: &mut Window, cx: &mut App) -> AnyView {
    cx.new(|cx: &mut Context<Computer>| {
        cx.observe_window_activation(window, |this, window, cx| {
            if window.is_window_active() {
                this.load(cx);
            }
        })
        .detach();
        let mut panel = Computer::new(ctx);
        panel.load(cx);
        panel.load_chrome(None, cx);
        panel
    })
    .into()
}

struct Computer {
    ctx: PaneContext,
    status: Resource<ComputerUseStatus>,
    apps: Resource<ListComputerUseAppsResponse>,
    chrome: Resource<GetRealChromeResponse>,
    refresh_pending: bool,
}

enum Action {
    Read,
    Enable(SetComputerUseEnabledRequest),
    Profile(SetComputerUseProfileRequest),
    Permission(RequestComputerUsePermissionRequest),
}

impl Computer {
    fn new(ctx: PaneContext) -> Self {
        Self {
            ctx,
            status: Resource::default(),
            apps: Resource::default(),
            chrome: Resource::default(),
            refresh_pending: false,
        }
    }

    fn load(&mut self, cx: &mut Context<Self>) {
        if self.status.loading() {
            self.refresh_pending = true;
        } else {
            self.request(Action::Read, cx);
        }
    }

    fn request(&mut self, action: Action, cx: &mut Context<Self>) {
        if self.status.loading() {
            return;
        }
        let service = self.ctx.service.clone();
        self.refresh_pending = false;
        self.status.refresh_then(
            cx,
            |this| &mut this.status,
            async move {
                let status = match action {
                    Action::Read => {
                        service
                            .get_computer_use_status(GetComputerUseStatusRequest {})
                            .await?
                            .status
                    }
                    Action::Enable(request) => {
                        service.set_computer_use_enabled(request).await?.status
                    }
                    Action::Profile(request) => {
                        service.set_computer_use_profile(request).await?.status
                    }
                    Action::Permission(request) => {
                        service
                            .request_computer_use_permission(request)
                            .await?
                            .status
                    }
                };
                status.ok_or_else(|| tt("common.status.unavailable").to_owned())
            },
            |this, cx| {
                if this.refresh_pending {
                    this.load(cx);
                    return;
                }
                if this.custom().is_some() {
                    if !this.apps.loading() && this.apps.data().is_none() {
                        let service = this.ctx.service.clone();
                        this.apps.load(cx, |this| &mut this.apps, async move {
                            service
                                .list_computer_use_apps(ListComputerUseAppsRequest {})
                                .await
                        });
                    }
                } else {
                    this.apps.clear();
                }
            },
        );
    }
}

impl Render for Computer {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::from_appearance(window.appearance());
        let mut body = pane::body("computer-settings", theme)
            .gap(px(8.))
            .text_size(px(12.))
            .text_color(theme.muted)
            .child(self.chrome_options(theme, cx))
            .child(pane::section(tt("settings.computer.title"), theme).mt(px(16.)))
            .child(tt("settings.computer.description"));
        if let Some(error) = self.status.error().or(self.apps.error()) {
            body = body.child(pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.load(cx)),
            ));
        }
        let Some(status) = self.status.data() else {
            return body.when(self.status.loading(), |body| {
                body.child(pane::loading(theme))
            });
        };
        let busy = self.status.loading();
        let enabled = status.enabled;
        let title = tt("settings.computer.enabled");
        body = body.child(pane::setting(
            title,
            pane::switch("enabled", title, enabled, theme)
                .disabled(busy || !status.supported)
                .on_click(cx.listener(move |this, _, _, cx| {
                    this.request(
                        Action::Enable(SetComputerUseEnabledRequest { enabled: !enabled }),
                        cx,
                    )
                })),
            theme,
        ));
        let current = status
            .profiles
            .iter()
            .find(|profile| profile.id == status.active_profile_id);
        let menu = pane::select_menu(
            "profile",
            current.map_or_else(
                || status.active_profile_id.clone(),
                |profile| profile.name.clone(),
            ),
            theme,
        )
        .disabled(busy)
        .items(status.profiles.iter().map(|profile| {
            let id = profile.id.clone();
            menu_item(profile.name.clone())
                .selected(id == status.active_profile_id)
                .on_click(cx.listener(move |this, _, _, cx| {
                    this.request(
                        Action::Profile(SetComputerUseProfileRequest {
                            active_profile_id: id.clone(),
                            custom: None,
                        }),
                        cx,
                    );
                }))
        }));
        body = body.child(pane::setting(
            tt("settings.computer.profile.title"),
            menu,
            theme,
        ));
        let note = match status.active_profile_id.as_str() {
            "strict" => tt("settings.computer.profile.strict"),
            "standard" => tt("settings.computer.profile.standard"),
            "full" => tt("settings.computer.profile.full"),
            "custom" => tt("settings.computer.profile.custom"),
            _ => "",
        };
        body.when(!note.is_empty(), |body| body.child(note))
            .when_some(self.custom(), |body, profile| {
                body.child(self.custom_options(status, profile, theme, cx))
            })
            .when(!status.unavailable_reason.is_empty(), |body| {
                body.child(status.unavailable_reason.clone())
            })
            .when(!status.permissions.is_empty(), |body| {
                body.child(self.permissions(status, theme, cx))
            })
    }
}
