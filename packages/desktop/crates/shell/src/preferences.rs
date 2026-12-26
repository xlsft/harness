//! Keep device preferences current independently of which settings pane is mounted.

use gpui::{App, AppContext, Context, Entity, Global};
use harness_actions::Service;
use harness_locales::tt;
use harness_session::Session;
use harness_ui::Theme;
use harness_wire::harness::agent::v1::{
    DeviceSettings, GetDeviceSettingsRequest, UpdateDeviceSettingsRequest,
};

use super::{Shell, resource::Resource};

/// Notifies host controls outside the render tree after a saved language change.
pub struct LanguageChanged;
impl Global for LanguageChanged {}

pub(crate) struct LocaleWriter(pub fn(&str) -> std::io::Result<()>);
impl Global for LocaleWriter {}

// The connection owns the request, including when its last settings pane closes.
struct ActiveDevice(Entity<Device>);
impl Global for ActiveDevice {}

#[derive(Default)]
pub(crate) struct Device {
    pub(crate) settings: Resource<DeviceSettings>,
    saving: bool,
    invalidated: bool,
}

impl Device {
    pub(crate) fn shared(cx: &mut App) -> Entity<Self> {
        if let Some(active) = cx.try_global::<ActiveDevice>() {
            return active.0.clone();
        }
        let device = cx.new(|_| Self::default());
        cx.set_global(ActiveDevice(device.clone()));
        device
    }

    fn disconnect(cx: &mut App) {
        if cx.has_global::<ActiveDevice>() {
            let device = cx.remove_global::<ActiveDevice>().0;
            device.update(cx, |device, _| device.settings.clear());
        }
    }

    pub(crate) fn load(
        &mut self,
        service: &Service,
        patch: Option<UpdateDeviceSettingsRequest>,
        cx: &mut Context<Self>,
    ) {
        if self.settings.loading()
            || (patch.is_none()
                && self.settings.data().is_some()
                && self.settings.error().is_none())
        {
            return;
        }
        self.request(service, patch, cx);
    }

    fn refresh(&mut self, service: &Service, cx: &mut Context<Self>) {
        // A settings write can publish its own invalidation before its reply arrives.
        if self.settings.loading() && self.saving {
            self.invalidated = true;
            return;
        }
        self.request(service, None, cx);
    }

    fn request(
        &mut self,
        service: &Service,
        patch: Option<UpdateDeviceSettingsRequest>,
        cx: &mut Context<Self>,
    ) {
        self.saving = patch.is_some();
        self.invalidated = false;
        let client = service.clone();
        let follow_up = service.clone();
        self.settings.refresh_then(
            cx,
            |this| &mut this.settings,
            async move {
                let value = match patch {
                    Some(request) => client.update_device_settings(request).await?.settings,
                    None => {
                        client
                            .get_device_settings(GetDeviceSettingsRequest {})
                            .await?
                            .settings
                    }
                };
                value.ok_or_else(|| tt("settings.appearance.loadError").to_owned())
            },
            move |this, cx| {
                if let Some(settings) = this.settings.data()
                    && !settings.theme.is_empty()
                {
                    Theme::apply(&settings.theme, cx);
                }
                if this.invalidated {
                    this.refresh(&follow_up, cx);
                }
            },
        );
    }
}

#[derive(Default)]
pub(super) struct Preferences {
    log: String,
    consumed: u64,
}

impl Preferences {
    fn changed(&mut self, session: &Session) -> bool {
        if self.log != session.log_id() {
            self.log = session.log_id().to_owned();
            self.consumed = 0;
        }
        let revision = session.device_revision();
        std::mem::replace(&mut self.consumed, revision) != revision
    }
}

impl Shell {
    /// Enable profile settings and supply the host's language persistence operation.
    pub fn with_preferences(
        mut self,
        write: fn(&str) -> std::io::Result<()>,
        cx: &mut Context<Self>,
    ) -> Self {
        cx.set_global(LocaleWriter(write));
        self.preferences = Some(Preferences::default());
        self
    }

    pub(super) fn reset_preferences(&mut self, cx: &mut Context<Self>) {
        if let Some(preferences) = self.preferences.as_mut() {
            *preferences = Preferences::default();
        }
        Device::disconnect(cx);
    }

    pub(super) fn observe_preferences(&mut self, session: &Session, cx: &mut Context<Self>) {
        if let Some(preferences) = self.preferences.as_mut() {
            if self.active.is_none() {
                preferences.consumed = 0;
            }
            if preferences.changed(session) {
                self.refresh_preferences(cx);
            }
        }
    }

    pub(super) fn refresh_preferences(&mut self, cx: &mut Context<Self>) {
        if self.preferences.is_some() {
            let service = self.service();
            Device::shared(cx).update(cx, |device, cx| device.refresh(&service, cx));
        }
    }
}

#[cfg(test)]
#[path = "preferences/test/fixtures/device.rs"]
mod tests;
