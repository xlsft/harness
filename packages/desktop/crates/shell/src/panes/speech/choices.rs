use super::*;
use harness_ui::menu_item;

#[derive(Clone, Copy, PartialEq)]
pub(super) enum Field {
    Synced,
    Device,
    Model,
    Language,
    Voice,
    Speed,
}

impl Field {
    fn label(self) -> &'static str {
        match self {
            Self::Synced => tt("speech.scope.global"),
            Self::Device => tt("speech.scope.device"),
            Self::Model => tt("composer.model.label"),
            Self::Language => tt("settings.language.label"),
            Self::Voice => tt("speech.readAloud.voice"),
            Self::Speed => tt("speech.readAloud.speed"),
        }
    }

    fn device(self, provider: Option<&str>) -> bool {
        self == Self::Device || (self != Self::Synced && provider.is_some_and(|id| !id.is_empty()))
    }

    fn patch(
        self,
        kind: Kind,
        settings: &agent::SpeechSettings,
        value: &str,
    ) -> Option<agent::UpdateSpeechSettingsRequest> {
        let mut request = agent::UpdateSpeechSettingsRequest::default();
        match kind {
            Kind::Stt => {
                let device =
                    self.device(settings.device_stt.as_ref().map(|s| s.provider_id.as_str()));
                if !device && !settings.synced_available {
                    return None;
                }
                let mut next = if device {
                    &settings.device_stt
                } else {
                    &settings.synced_stt
                }
                .clone()
                .unwrap_or_default();
                match self {
                    Self::Synced | Self::Device => {
                        next.provider_id = value.into();
                        next.model.clear();
                    }
                    Self::Model => next.model = value.into(),
                    Self::Language => next.language = value.into(),
                    _ => return None,
                }
                if device {
                    request.device_stt = Some(next)
                } else {
                    request.synced_stt = Some(next)
                }
            }
            Kind::Tts => {
                let device =
                    self.device(settings.device_tts.as_ref().map(|s| s.provider_id.as_str()));
                if !device && !settings.synced_available {
                    return None;
                }
                let mut next = if device {
                    &settings.device_tts
                } else {
                    &settings.synced_tts
                }
                .clone()
                .unwrap_or_default();
                match self {
                    Self::Synced | Self::Device => {
                        next.provider_id = value.into();
                        next.model.clear();
                        next.voice.clear();
                    }
                    Self::Model => next.model = value.into(),
                    Self::Voice => next.voice = value.into(),
                    Self::Speed if SPEEDS.contains(&value) => next.speed = value.parse().ok()?,
                    _ => return None,
                }
                if device {
                    request.device_tts = Some(next)
                } else {
                    request.synced_tts = Some(next)
                }
            }
            Kind::Unspecified => return None,
        }
        Some(request)
    }
}

const SPEEDS: [&str; 5] = ["0.75", "1", "1.25", "1.5", "2"];
const LANGUAGES: [(&str, &str); 13] = [
    ("en", "English"),
    ("ru", "Русский"),
    ("uk", "Українська"),
    ("de", "Deutsch"),
    ("fr", "Français"),
    ("es", "Español"),
    ("it", "Italiano"),
    ("pt", "Português"),
    ("pl", "Polski"),
    ("tr", "Türkçe"),
    ("zh", "中文"),
    ("ja", "日本語"),
    ("ko", "한국어"),
];

fn default_option(hint: &str) -> (String, String) {
    let mut label = tt("common.option.default").to_owned();
    if !hint.is_empty() {
        label.push_str(&format!(" · {hint}"));
    }
    (String::new(), label)
}

impl Speech {
    pub(super) fn select(&mut self, field: Field, value: &str, cx: &mut Context<Self>) {
        let Some(settings) = self.settings.data() else {
            return;
        };
        if !value.is_empty() && matches!(field, Field::Device | Field::Synced) {
            let location = if field == Field::Device {
                Location::Local
            } else {
                Location::Global
            };
            if !self
                .providers()
                .any(|p| p.id == value && p.location() == location && p.available)
            {
                return;
            }
        }
        if let Some(patch) = field.patch(self.kind, settings, value) {
            self.update(Some(patch), cx);
        }
    }

    fn choice(
        &self,
        field: Field,
        value: &str,
        choices: Vec<(String, String)>,
        disabled: bool,
        theme: Theme,
        cx: &Context<Self>,
    ) -> Div {
        let label = choices
            .iter()
            .find(|(id, _)| id == value)
            .map(|(_, s)| s.as_str())
            .unwrap_or(value)
            .to_owned();
        let kind = self.kind;
        let owner = self.active().map(|p| p.id.clone());
        let items = choices.into_iter().map(|(id, name)| {
            let selected = id == value;
            let owner = owner.clone();
            menu_item(name)
                .selected(selected)
                .on_click(cx.listener(move |this, _, _, cx| {
                    if !selected
                        && this.kind == kind
                        && this.active().map(|p| &p.id) == owner.as_ref()
                    {
                        this.select(field, &id, cx);
                    }
                }))
        });
        pane::setting(
            field.label(),
            pane::select_menu(("speech-choice", field as usize), label, theme)
                .disabled(disabled || self.settings.loading())
                .items(items),
            theme,
        )
    }

    pub(super) fn defaults(
        &self,
        settings: &agent::SpeechSettings,
        theme: Theme,
        cx: &Context<Self>,
    ) -> Div {
        let (synced, device, model) = if self.kind == Kind::Stt {
            (
                settings.synced_stt.as_ref().map(|s| &s.provider_id),
                settings.device_stt.as_ref().map(|s| &s.provider_id),
                settings.stt.as_ref().map(|s| &s.model),
            )
        } else {
            (
                settings.synced_tts.as_ref().map(|s| &s.provider_id),
                settings.device_tts.as_ref().map(|s| &s.provider_id),
                settings.tts.as_ref().map(|s| &s.model),
            )
        };
        let mut body = column()
            .flex_none()
            .child(pane::section(tt("speech.defaults.title"), theme));
        for (field, scope, current, empty) in [
            (
                Field::Synced,
                Location::Global,
                synced,
                tt("speech.providers.none"),
            ),
            (
                Field::Device,
                Location::Local,
                device,
                tt("speech.defaults.inherit"),
            ),
        ] {
            let value = current.map_or("", String::as_str);
            let mut options = vec![(String::new(), empty.to_owned())];
            options.extend(
                self.providers()
                    .filter(|p| p.location() == scope && (p.available || p.id == value))
                    .map(|p| (p.id.clone(), p.display_name.clone())),
            );
            let disabled = scope == Location::Global && !settings.synced_available;
            body = body.child(self.choice(field, value, options, disabled, theme, cx));
            if disabled {
                body = body.child(
                    div()
                        .text_color(theme.muted)
                        .child(tt("speech.defaults.connectionRequired")),
                );
            }
        }
        let Some(active) = self.active() else {
            return self.playback(body, theme, cx);
        };
        let local = active.location() == Location::Local;
        let locked = !local && !settings.synced_available;
        let model = model.map_or("", String::as_str);
        if !active.models.is_empty() {
            let mut options = vec![default_option(&active.default_model)];
            options.extend(
                active
                    .models
                    .iter()
                    .filter(|m| !local || m.installed || m.id == model)
                    .map(|m| (m.id.clone(), m.display_name.clone())),
            );
            body = body.child(self.choice(Field::Model, model, options, locked, theme, cx));
        }
        if self.kind == Kind::Stt {
            if active.supports_language
                && let Some(stt) = &settings.stt
            {
                let mut options = vec![(
                    String::new(),
                    tt("speech.dictation.detectLanguage").to_owned(),
                )];
                options.extend(LANGUAGES.map(|(id, name)| (id.to_owned(), name.to_owned())));
                body = body.child(self.choice(
                    Field::Language,
                    &stt.language,
                    options,
                    locked,
                    theme,
                    cx,
                ));
            }
        } else if let Some(tts) = &settings.tts {
            // Provider discovery can fail offline. The bundled voices remain selectable.
            let voices = self
                .voices
                .data()
                .map_or(&active.voices, |response| &response.voices);
            let mut options = vec![default_option(&active.default_voice)];
            options.extend(
                voices
                    .iter()
                    .filter(|v| !local || v.installed || v.id == tts.voice)
                    .map(|v| {
                        let label = if v.language.is_empty() {
                            v.display_name.clone()
                        } else {
                            format!("{} · {}", v.display_name, v.language)
                        };
                        (v.id.clone(), label)
                    }),
            );
            if options.len() > 1 {
                body =
                    body.child(self.choice(Field::Voice, &tts.voice, options, locked, theme, cx));
            }
            let speed = if tts.speed == 0. { 1. } else { tts.speed };
            let options = SPEEDS
                .into_iter()
                .map(|v| (v.into(), format!("{v}×")))
                .collect();
            body = body.child(self.choice(
                Field::Speed,
                &speed.to_string(),
                options,
                locked || !active.supports_speed,
                theme,
                cx,
            ));
        }
        self.playback(body, theme, cx)
    }
}

#[cfg(test)]
mod tests;
