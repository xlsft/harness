use super::Settings;
use crate::preferences::Device;
use gpui::{Context, Div, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{Theme, column, menu_item, pane};
use harness_wire::harness::agent::v1::{GetDeviceSettingsRequest, UpdateDeviceSettingsRequest};

impl Settings {
    pub(super) fn load_device(
        &mut self,
        patch: Option<UpdateDeviceSettingsRequest>,
        cx: &mut Context<Self>,
    ) {
        if self.device.loading() {
            return;
        }
        if patch.is_none() && cx.try_global::<Device>().is_some() {
            self.device.clear();
            cx.notify();
            return;
        }
        let service = self.ctx.service.clone();
        let reading = patch.is_none();
        self.device.load_then(
            cx,
            |this| &mut this.device,
            async move {
                let settings = match patch {
                    Some(request) => service.update_device_settings(request).await?.settings,
                    None => {
                        service
                            .get_device_settings(GetDeviceSettingsRequest {})
                            .await?
                            .settings
                    }
                };
                settings.ok_or_else(|| tt("settings.appearance.loadError").into())
            },
            move |this, cx| {
                if let Some(settings) = this.device.data()
                    && (!reading || cx.try_global::<Device>().is_none())
                {
                    Device::apply(settings.clone(), cx);
                }
                this.device.clear();
            },
        );
    }

    pub(super) fn device_options(&self, theme: Theme, cx: &mut Context<Self>) -> Div {
        if let Some(error) = self.device.error() {
            return pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.load_device(None, cx)),
            );
        }
        if self.device.loading() {
            return pane::loading(theme);
        }
        let Some(device) = cx.try_global::<Device>().map(|value| &value.0) else {
            return pane::loading(theme);
        };
        let body = column().min_w_0().flex_none().gap(px(8.));
        if self.section == "sessions" {
            let enabled = device.notifications;
            return body
                .child(pane::section(tt("settings.sessions.defaults"), theme))
                .child(pane::setting(
                    tt("settings.notifications.title"),
                    pane::switch(
                        "notifications",
                        tt("settings.notifications.title"),
                        enabled,
                        theme,
                    )
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.load_device(
                            Some(UpdateDeviceSettingsRequest {
                                notifications: Some(!enabled),
                                ..Default::default()
                            }),
                            cx,
                        );
                    })),
                    theme,
                ));
        }
        let modes = [
            ("system", tt("settings.appearance.theme.system")),
            ("light", tt("settings.appearance.theme.light")),
            ("dark", tt("settings.appearance.theme.dark")),
        ];
        let label = modes
            .iter()
            .find(|(mode, _)| *mode == Theme::mode())
            .map_or(tt("settings.appearance.theme.system"), |(_, label)| *label);
        let options = modes.map(|(value, label)| {
            menu_item(label)
                .selected(Theme::mode() == value)
                .on_click(cx.listener(move |this, _, _, cx| {
                    if value != Theme::mode() {
                        this.load_device(
                            Some(UpdateDeviceSettingsRequest {
                                theme: Some(value.into()),
                                ..Default::default()
                            }),
                            cx,
                        );
                    }
                }))
        });
        body.child(pane::section(tt("settings.appearance.title"), theme))
            .child(pane::setting(
                tt("settings.appearance.theme.label"),
                pane::select_menu("appearance-mode", label, theme).items(options),
                theme,
            ))
            .child(
                div()
                    .text_color(theme.muted)
                    .child(tt("settings.appearance.theme.hint")),
            )
    }
}
