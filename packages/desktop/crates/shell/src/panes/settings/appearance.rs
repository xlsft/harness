mod palettes;
mod preview;

use super::Settings;
use gpui::{Context, Div, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{Theme, column, menu_item, pane};
use harness_wire::harness::agent::v1::UpdateDeviceSettingsRequest;

impl Settings {
    pub(super) fn load_device(
        &mut self,
        patch: Option<UpdateDeviceSettingsRequest>,
        cx: &mut Context<Self>,
    ) {
        self.device
            .update(cx, |device, cx| device.load(&self.ctx.service, patch, cx));
    }

    pub(super) fn device_options(&self, cx: &mut Context<Self>) -> Div {
        let controls = self.device_controls(cx);
        if self.section != "appearance" {
            return controls;
        }
        column()
            .flex_none()
            .min_w_0()
            .gap(px(18.))
            .child(controls)
            .children(palettes::picker(cx))
    }

    fn device_controls(&self, cx: &mut Context<Self>) -> Div {
        let theme = Theme::current();

        let settings = &self.device.read(cx).settings;
        let body = column().min_w_0().flex_none().gap(px(8.));
        let failure = settings.error().map(|error| {
            pane::retry(
                error.to_owned(),
                cx.listener(|this, _, _, cx| this.load_device(None, cx)),
            )
        });
        if self.section == "sessions" {
            if let Some(failure) = failure {
                return failure;
            }
            let Some(device) = settings.data() else {
                return pane::loading();
            };
            let enabled = device.notifications;
            return body
                .child(pane::section(tt("settings.sessions.defaults")))
                .child(pane::setting(
                    tt("settings.notifications.title"),
                    pane::switch("notifications", tt("settings.notifications.title"), enabled)
                        .on_click(cx.listener(move |this, _, _, cx| {
                            this.load_device(
                                Some(UpdateDeviceSettingsRequest {
                                    notifications: Some(!enabled),
                                    ..Default::default()
                                }),
                                cx,
                            );
                        })),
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
        body.child(pane::section(tt("settings.appearance.title")))
            .child(pane::setting(
                tt("settings.appearance.theme.label"),
                pane::select_menu("appearance-mode", label).items(options),
            ))
            .child(
                div()
                    .text_color(theme.muted)
                    .child(tt("settings.appearance.theme.hint")),
            )
            .children(failure)
    }
}
