//! Speech preferences belong to the active connection. Device overrides never enter a synced patch.

mod choices;
mod management;
mod preview;
mod view;

use super::{PaneContext, resource::Resource};
use gpui::{AnyView, App, Context, Div, Window, div, prelude::*, px};
use harness_actions::Service;
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, button, column, pane, row};
use harness_wire::harness::{
    agent::v1 as agent,
    speech::v1::{self as speech, SpeechKind as Kind, SpeechLocation as Location, SpeechProvider},
};
use management::{Download, Form};
use std::collections::HashMap;

pub(super) fn open(ctx: PaneContext, _: &mut Window, cx: &mut App) -> AnyView {
    cx.new(|cx| {
        let kind = if ctx.section.as_deref() == Some("tts") {
            Kind::Tts
        } else {
            Kind::Stt
        };
        let mut pane = Speech::new(ctx.service, kind);
        Speech::watch_playback(cx);
        pane.load(cx);
        pane
    })
    .into()
}

struct Speech {
    service: Service,
    kind: Kind,
    settings: Resource<agent::SpeechSettings>,
    providers: Resource<agent::ListSpeechProvidersResponse>,
    models: Resource<agent::ListLocalSpeechModelsResponse>,
    voices: Resource<agent::ListSpeechVoicesResponse>,
    change: Resource<()>,
    downloads: HashMap<String, Download>,
    form: Option<Form>,
    selected: Option<String>,
    adding: bool,
    preference_failed: bool,
}

impl Speech {
    fn new(service: Service, kind: Kind) -> Self {
        Self {
            service,
            kind,
            settings: Resource::default(),
            providers: Resource::default(),
            models: Resource::default(),
            voices: Resource::default(),
            change: Resource::default(),
            downloads: HashMap::new(),
            form: None,
            selected: None,
            adding: false,
            preference_failed: false,
        }
    }

    fn load(&mut self, cx: &mut Context<Self>) {
        if self.settings.loading() || self.change.loading() {
            return;
        }
        self.change.clear();
        self.update(None, cx);
        self.catalog(cx);
    }

    fn update(
        &mut self,
        request: Option<agent::UpdateSpeechSettingsRequest>,
        cx: &mut Context<Self>,
    ) {
        if self.settings.loading() {
            return;
        }
        crate::playback::close_preview(cx.entity_id(), cx);
        let service = self.service.clone();
        self.settings.refresh_then(
            cx,
            |this| &mut this.settings,
            async move {
                let settings = match request {
                    Some(patch) => service.update_speech_settings(patch).await?.settings,
                    None => {
                        service
                            .get_speech_settings(Default::default())
                            .await?
                            .settings
                    }
                };
                settings.ok_or_else(|| tt("settings.preferences.loadError").into())
            },
            Self::discover,
        );
    }

    fn catalog(&mut self, cx: &mut Context<Self>) {
        let service = self.service.clone();
        self.providers.refresh_then(
            cx,
            |this| &mut this.providers,
            async move { service.list_speech_providers(Default::default()).await },
            Self::discover,
        );
        let service = self.service.clone();
        self.models.refresh_then(
            cx,
            |this| &mut this.models,
            async move { service.list_local_speech_models(Default::default()).await },
            Self::resume,
        );
    }

    fn providers(&self) -> impl Iterator<Item = &SpeechProvider> {
        self.providers
            .data()
            .into_iter()
            .flat_map(|list| &list.providers)
            .filter(|p| {
                p.kind() == self.kind && matches!(p.location(), Location::Local | Location::Global)
            })
    }

    fn models(&self, provider: &str) -> impl Iterator<Item = &agent::LocalSpeechModel> {
        self.models
            .data()
            .into_iter()
            .flat_map(|list| &list.models)
            .filter(move |m| m.kind() == self.kind && m.provider_id == provider)
    }

    fn active(&self) -> Option<&SpeechProvider> {
        let settings = self.settings.data()?;
        let id = match self.kind {
            Kind::Stt => &settings.stt.as_ref()?.provider_id,
            Kind::Tts => &settings.tts.as_ref()?.provider_id,
            Kind::Unspecified => return None,
        };
        self.providers().find(|p| &p.id == id)
    }

    fn discover(&mut self, cx: &mut Context<Self>) {
        if self.kind != Kind::Tts {
            crate::playback::close_preview(cx.entity_id(), cx);
        }
        self.voices.clear();
        if self.kind != Kind::Tts || self.providers.loading() || self.settings.loading() {
            return;
        }
        let Some(provider) = self.active().filter(|p| p.lists_voices && p.available) else {
            return;
        };
        let request = agent::ListSpeechVoicesRequest {
            provider_id: provider.id.clone(),
            model: self
                .settings
                .data()
                .and_then(|s| s.tts.as_ref())
                .map(|t| t.model.clone())
                .unwrap_or_default(),
        };
        let service = self.service.clone();
        self.voices.load(cx, |this| &mut this.voices, async move {
            service.list_speech_voices(request).await
        });
    }
}
