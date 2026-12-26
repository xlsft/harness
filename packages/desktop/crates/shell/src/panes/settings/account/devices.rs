use super::super::activity::{activity, date};
use super::Account;
use gpui::{Context, Div, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, button, column, icon, pane, row};
use harness_wire::harness::auth::v1::{Device, ListDevicesRequest, RevokeDeviceRequest};

fn can_revoke(devices: &[Device], id: &str) -> bool {
    !id.is_empty()
        && devices
            .iter()
            .any(|device| device.id == id && !device.current)
}

impl Account {
    pub(super) fn load_devices(&mut self, cx: &mut Context<Self>) {
        self.confirming = None;
        let service = self.ctx.service.clone();
        self.devices
            .refresh(cx, |this| &mut this.devices, async move {
                service.list_devices(ListDevicesRequest::default()).await
            });
    }

    fn revoke(&mut self, id: &str, cx: &mut Context<Self>) {
        if self.revoke.loading()
            || self.devices.loading()
            || !self
                .devices
                .data()
                .is_some_and(|response| can_revoke(&response.devices, id))
        {
            return;
        }
        if self.confirming.as_deref() != Some(id) {
            self.confirming = Some(id.into());
            cx.notify();
            return;
        }
        self.confirming = None;
        let service = self.ctx.service.clone();
        let request = RevokeDeviceRequest {
            device_id: id.to_owned(),
        };
        self.revoke.load_then(
            cx,
            |this| &mut this.revoke,
            async move {
                service.revoke_device(request).await?;
                Ok(())
            },
            |this, cx| this.load_devices(cx),
        );
    }

    pub(super) fn devices_view(&self, theme: Theme, cx: &mut Context<Self>) -> Div {
        let disabled = self.devices.loading() || self.revoke.loading();
        let devices = self
            .devices
            .data()
            .map_or(&[][..], |reply| reply.devices.as_slice());
        column()
            .flex_none()
            .gap(px(8.))
            .child(pane::section(tt("account.devices.title"), theme))
            .child(
                div()
                    .text_color(theme.muted)
                    .child(tt("account.devices.description")),
            )
            .when_some(self.devices.error(), |body, error| {
                body.child(pane::retry(
                    error.to_owned(),
                    theme,
                    cx.listener(|this, _, _, cx| this.load_devices(cx)),
                ))
            })
            .when_some(self.revoke.error(), |body, error| {
                body.child(pane::error(error.to_owned(), theme))
            })
            .when(disabled, |body| body.child(pane::loading(theme)))
            .children(devices.iter().enumerate().map(|(i, device)| {
                let label = if device.name.is_empty() {
                    tt("account.devices.unnamed")
                } else {
                    &device.name
                };
                let system = [device.os.as_str(), device.arch.as_str()]
                    .into_iter()
                    .filter(|s| !s.is_empty())
                    .collect::<Vec<_>>()
                    .join("/");
                let client = [system.as_str(), device.client_name.as_str()]
                    .into_iter()
                    .filter(|s| !s.is_empty())
                    .collect::<Vec<_>>()
                    .join(" · ");
                let details = format_tt(
                    "account.devices.activity",
                    &[
                        &client,
                        &date(&device.created_at),
                        &activity(&device.last_seen_at, false),
                    ],
                );
                let id = device.id.clone();
                let confirming = self.confirming.as_deref() == Some(&id);
                row()
                    .gap_2()
                    .child(icon("monitor", 15., theme.muted))
                    .child(pane::caption(label.to_owned(), details, theme))
                    .when(device.current, |line| {
                        line.child(
                            div()
                                .text_color(theme.accent)
                                .child(tt("account.devices.current")),
                        )
                    })
                    .when(!device.current, |line| {
                        line.child(
                            button(
                                ("revoke-device", i),
                                if confirming {
                                    tt("account.signOutConfirm")
                                } else {
                                    tt("account.signOut")
                                },
                                theme,
                            )
                            .color(theme.bad)
                            .disabled(disabled || id.is_empty())
                            .on_click(cx.listener(move |this, _, _, cx| this.revoke(&id, cx))),
                        )
                    })
            }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn never_revoke_the_current_or_missing_device() {
        let devices = [
            Device {
                id: "current".into(),
                current: true,
                ..Default::default()
            },
            Device {
                id: "other".into(),
                ..Default::default()
            },
        ];
        assert!(can_revoke(&devices, "other"));
        for id in ["current", "missing", ""] {
            assert!(!can_revoke(&devices, id));
        }
    }
}
