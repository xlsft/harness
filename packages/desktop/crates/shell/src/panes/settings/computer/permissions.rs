use super::{Action, Computer};
use gpui::{Context, Div, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{Theme, button, column, icon, monogram, pane, row};
use harness_wire::harness::agent::v1::{
    ComputerUsePermission, ComputerUseStatus, RequestComputerUsePermissionRequest,
};
use std::path::Path;

fn settings_url(permission: &ComputerUsePermission) -> Option<&str> {
    let pane = permission
        .settings_url
        .strip_prefix("x-apple.systempreferences:com.apple.preference.security?")?;
    matches!(
        (permission.id.as_str(), pane),
        ("screen_recording", "Privacy_ScreenCapture") | ("accessibility", "Privacy_Accessibility")
    )
    .then_some(&permission.settings_url)
}

impl Computer {
    pub(super) fn permissions(
        &self,
        status: &ComputerUseStatus,
        theme: Theme,
        cx: &Context<Self>,
    ) -> Div {
        let app = Path::new(&status.app_path);
        column()
            .flex_none()
            .gap(px(8.))
            .child(pane::setting(
                tt("settings.computer.permissions.title"),
                button("check-permissions", tt("diagnostics.health.retry"), theme)
                    .disabled(self.status.loading())
                    .on_click(cx.listener(|this, _, _, cx| this.load(cx))),
                theme,
            ))
            .child(tt("settings.computer.permissions.description"))
            .children(status.permissions.iter().enumerate().map(|(index, p)| {
                let glyph = if p.id == "screen_recording" {
                    "monitor"
                } else {
                    "cursor"
                };
                let (label, color) = if p.granted {
                    (tt("settings.computer.permissions.allowed"), theme.ok)
                } else {
                    (tt("settings.computer.permissions.denied"), theme.warn)
                };
                let mut item = row()
                    .gap(px(12.))
                    .p(px(12.))
                    .child(monogram(
                        icon(glyph, 16., if p.granted { theme.text } else { theme.muted }),
                        theme,
                    ))
                    .child(
                        column()
                            .flex_1()
                            .min_w_0()
                            .child(
                                row()
                                    .gap(px(8.))
                                    .child(div().text_color(theme.strong).child(p.name.clone()))
                                    .child(div().text_color(color).child(label)),
                            )
                            .child(p.description.clone()),
                    );
                if !p.granted
                    && let Some(url) = settings_url(p)
                {
                    let url = url.to_owned();
                    let id = p.id.clone();
                    item = item.child(
                        button(
                            ("open-permission", index),
                            tt("settings.computer.permissions.open"),
                            theme,
                        )
                        .disabled(self.status.loading())
                        .on_click(cx.listener(move |this, _, _, cx| {
                            this.request(
                                Action::Permission(RequestComputerUsePermissionRequest {
                                    id: id.clone(),
                                }),
                                cx,
                            );
                            // The user can still add the bundle manually if the helper is unavailable.
                            cx.open_url(&url);
                        })),
                    );
                }
                column().flex_none().child(item).when(
                    !p.granted && !p.how_to_grant.is_empty(),
                    |card| {
                        card.child(
                            column()
                                .bg(theme.hover)
                                .gap(px(8.))
                                .p(px(12.))
                                .pl(px(52.))
                                .child(p.how_to_grant.clone())
                                .when(
                                    app.is_absolute()
                                        && app.extension().is_some_and(|suffix| suffix == "app"),
                                    |help| {
                                        let path = app.to_path_buf();
                                        help.child(
                                            button(
                                                ("show-app", index),
                                                tt("settings.computer.permissions.finder"),
                                                theme,
                                            )
                                            .on_click(move |_, _, cx| cx.reveal_path(&path)),
                                        )
                                    },
                                ),
                        )
                    },
                )
            }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn permissions_can_only_open_the_associated_system_pane() {
        let mut p = ComputerUsePermission {
            id: "accessibility".into(),
            settings_url:
                "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"
                    .into(),
            ..Default::default()
        };
        assert!(settings_url(&p).is_some());
        p.id = "screen_recording".into();
        assert_eq!(settings_url(&p), None);
        p.settings_url = "https://example.org".into();
        assert_eq!(settings_url(&p), None);
    }
}
