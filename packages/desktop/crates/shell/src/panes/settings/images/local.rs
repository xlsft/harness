use gpui::{Context, Div};
use harness_locales::tt;
use harness_ui::{Theme, menu_item, pane};
use harness_wire::harness::agent::v1::{
    GetDeviceSettingsRequest, ListLocalProvidersRequest, LocalProviderKind,
    UpdateDeviceSettingsRequest,
};

use super::Images;

impl Images {
    pub(super) fn load_local(&mut self, cx: &mut Context<Self>) {
        let service = self.ctx.service.clone();
        self.local.refresh(cx, |this| &mut this.local, async move {
            service
                .list_local_providers(ListLocalProvidersRequest { refresh: false })
                .await
        });
        let service = self.ctx.service.clone();
        self.device
            .refresh(cx, |this| &mut this.device, async move {
                service
                    .get_device_settings(GetDeviceSettingsRequest {})
                    .await?
                    .settings
                    .ok_or_else(|| tt("settings.appearance.loadError").to_owned())
            });
    }

    fn set_local(&mut self, id: String, cx: &mut Context<Self>) {
        if self.busy() {
            return;
        }
        let service = self.ctx.service.clone();
        self.device
            .refresh(cx, |this| &mut this.device, async move {
                service
                    .update_device_settings(UpdateDeviceSettingsRequest {
                        image_model: Some(id),
                        ..Default::default()
                    })
                    .await?
                    .settings
                    .ok_or_else(|| tt("settings.appearance.loadError").to_owned())
            });
    }

    pub(super) fn local_picker(&self, theme: Theme, cx: &Context<Self>) -> Option<Div> {
        let local = self.local.data()?;
        let selected = &self.device.data()?.image_model;
        let options: Vec<_> = local
            .providers
            .iter()
            .filter(|p| {
                p.enabled && !local.disabled_by_policy && p.kind() == LocalProviderKind::Images
            })
            .flat_map(|provider| {
                provider.models.iter().map(move |model| {
                    (
                        model.id.clone(),
                        format!("{} · {}", provider.name, model.name),
                    )
                })
            })
            .collect();
        if selected.is_empty() && options.is_empty() {
            return None;
        }
        let inherit = tt("speech.defaults.inherit");
        let label = options
            .iter()
            .find(|(id, _)| id == selected)
            .map(|(_, name)| name.as_str())
            .unwrap_or({
                if selected.is_empty() {
                    inherit
                } else {
                    selected
                }
            });
        let menu = pane::select_menu("device", label.to_owned(), theme)
            .disabled(self.busy())
            .item(
                menu_item(inherit)
                    .selected(selected.is_empty())
                    .on_click(cx.listener(|this, _, _, cx| this.set_local(String::new(), cx))),
            )
            .items(options.into_iter().map(|(id, label)| {
                menu_item(label)
                    .selected(id == *selected)
                    .on_click(cx.listener(move |this, _, _, cx| this.set_local(id.clone(), cx)))
            }));
        Some(pane::setting(tt("settings.images.device"), menu, theme))
    }
}
