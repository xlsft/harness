use super::Settings;
use crate::preferences::{Device, LocaleWriter};
use gpui::{Context, Div, div, prelude::*, px};
use harness_locales::{SUPPORTED, locale, native_name, set_locale, tt};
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

    fn choose_locale(&mut self, tag: &'static str, cx: &mut Context<Self>) {
        if self.language_save.loading() || tag == locale() {
            return;
        }
        let writer = cx.try_global::<LocaleWriter>().map(|writer| writer.0);
        let write = cx.background_executor().spawn(async move {
            if let Some(save) = writer
                && save(tag).is_ok()
            {
                return Ok(());
            }
            Err(tt("settings.language.saveError").into())
        });
        self.language_save.load_then(
            cx,
            |this| &mut this.language_save,
            write,
            move |this, cx| {
                if set_locale(tag) {
                    this.search.update(cx, |input, cx| {
                        input.set_placeholder(tt("common.action.search"), cx)
                    });
                    cx.set_global(crate::LanguageChanged);
                    cx.refresh_windows();
                }
            },
        );
    }

    pub(super) fn language(&self, theme: Theme, cx: &mut Context<Self>) -> Div {
        let choices = SUPPORTED.iter().map(|&tag| {
            menu_item(native_name(tag))
                .selected(locale() == tag)
                .on_click(cx.listener(move |this, _, _, cx| this.choose_locale(tag, cx)))
        });
        column()
            .gap(px(8.))
            .child(pane::section(tt("settings.account.title"), theme))
            .child(pane::setting(
                tt("settings.language.label"),
                pane::select_menu("settings-language", native_name(locale()), theme)
                    .disabled(self.language_save.loading())
                    .items(choices),
                theme,
            ))
            .when(self.language_save.loading(), |body| {
                body.child(pane::loading(theme))
            })
            .when_some(self.language_save.error(), |body, error| {
                body.child(pane::error(error.to_owned(), theme))
            })
    }
}
