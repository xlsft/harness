//! Keep device preferences current independently of which settings pane is mounted.

use gpui::{App, Context, Global, Task};
use harness_session::Session;
use harness_ui::Theme;
use harness_wire::harness::agent::v1::{DeviceSettings, GetDeviceSettingsRequest};

use super::Shell;

/// Notifies host controls outside the render tree after a saved language change.
pub struct LanguageChanged;
impl Global for LanguageChanged {}

pub(crate) struct LocaleWriter(pub fn(&str) -> std::io::Result<()>);
impl Global for LocaleWriter {}

pub(crate) struct Device(pub DeviceSettings, u64);
impl Global for Device {}

impl Device {
    fn revision(cx: &App) -> u64 {
        cx.try_global::<Self>().map_or(0, |device| device.1)
    }

    pub(crate) fn apply(settings: DeviceSettings, cx: &mut App) {
        if Theme::set_mode(&settings.theme) {
            cx.refresh_windows();
        }
        cx.set_global(Self(settings, Self::revision(cx) + 1));
    }
}

#[derive(Default)]
pub(super) struct Preferences {
    read: Option<Task<()>>,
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
            if cx.has_global::<Device>() {
                cx.remove_global::<Device>();
            }
        }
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
        let service = self.service();
        let Some(preferences) = self.preferences.as_mut() else {
            return;
        };
        let revision = Device::revision(cx);
        preferences.read = Some(cx.spawn(async move |view, cx| {
            // Older clients may lack this RPC. Keep the last theme until a successful refresh.
            let Ok(response) = service
                .get_device_settings(GetDeviceSettingsRequest {})
                .await
            else {
                return;
            };
            if let Some(settings) = response.settings {
                let _ = view.update(cx, |_, cx| {
                    // An intervening save from the settings pane supersedes this read.
                    if Device::revision(cx) == revision {
                        Device::apply(settings, cx);
                    }
                });
            }
        }));
    }
}
