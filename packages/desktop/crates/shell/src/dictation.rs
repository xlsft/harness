//! Dictation belongs to the current draft. Only the explicit send action can submit it.

#[cfg(test)]
mod tests;
mod view;

use std::{
    collections::VecDeque,
    io,
    time::{Duration, Instant},
};

use gpui::{Context, Task, Timer};
use harness_actions::Service;
use harness_locales::tt;
use harness_wire::harness::{
    agent::v1::{
        GetSpeechSettingsRequest, ListSpeechProvidersRequest, SttSettings, TranscribeAudioRequest,
        TranscribeAudioResponse,
    },
    speech::v1::{SpeechKind, SpeechProvider},
};

use super::{Shell, resource::Resource};

const SAMPLE_INTERVAL: Duration = Duration::from_millis(80);
const WAVE_BARS: usize = 240;
const WAV: &str = "audio/wav";

/// A single recording supplied by the host. Drop cancels without submitting audio.
pub trait Recording {
    /// Return linear amplitude, or None while the system permission dialog is up.
    fn level(&mut self) -> io::Result<Option<f32>>;
    /// Stop and return mono 16 kHz signed PCM16 WAV data.
    fn finish(self: Box<Self>) -> io::Result<Vec<u8>>;
}

type Request = fn() -> io::Result<Box<dyn Recording>>;

#[derive(Default)]
pub(super) struct Dictation {
    request: Option<Request>,
    settings: Resource<SttSettings>,
    recording: Option<Clip>,
    transcription: Resource<TranscribeAudioResponse>,
}

struct Clip {
    capture: Box<dyn Recording>,
    start: Option<Instant>,
    levels: VecDeque<f32>,
    _meter: Task<()>,
}

impl Dictation {
    pub(super) fn active(&self) -> bool {
        self.recording.is_some() || self.settings.loading() || self.transcription.loading()
    }

    pub(super) fn cancel(&mut self) {
        self.settings.clear();
        self.recording = None;
        self.transcription.clear();
    }
}

fn supported(settings: &SttSettings, providers: &[SpeechProvider]) -> bool {
    settings.provider_id != "browser"
        && providers.iter().any(|provider| {
            provider.id == settings.provider_id
                && provider.kind() == SpeechKind::Stt
                && provider.available
                && (provider.input_mime_types.is_empty()
                    || provider
                        .input_mime_types
                        .iter()
                        .any(|mime| mime.split(';').next() == Some(WAV)))
        })
}

async fn choose(service: Service) -> Result<SttSettings, String> {
    let settings = service
        .get_speech_settings(GetSpeechSettingsRequest {})
        .await?
        .settings
        .and_then(|settings| settings.stt)
        .filter(|settings| !settings.provider_id.is_empty())
        .ok_or_else(|| tt("Choose a dictation provider in Settings › Speech to text."))?;
    let list = service
        .list_speech_providers(ListSpeechProvidersRequest {
            kind: SpeechKind::Stt as i32,
        })
        .await?;
    if !supported(&settings, &list.providers) {
        return Err(tt("The dictation provider of Settings › Speech is not available.").into());
    }
    Ok(settings)
}

fn failure(error: io::Error) -> String {
    match error.kind() {
        io::ErrorKind::PermissionDenied => tt("Microphone access was denied."),
        io::ErrorKind::Unsupported => tt("Open the macOS app bundle to use dictation."),
        _ => tt("Could not record audio."),
    }
    .into()
}

fn transcription(settings: SttSettings, audio: Vec<u8>) -> TranscribeAudioRequest {
    TranscribeAudioRequest {
        audio,
        mime_type: WAV.into(),
        provider_id: settings.provider_id,
        language: settings.language,
        model: settings.model,
    }
}

fn suffix(draft: &str, text: &str) -> (std::ops::Range<usize>, String) {
    let end = draft.trim_end().len();
    let space = if draft.is_empty() { "" } else { " " };
    (end..draft.len(), format!("{space}{}", text.trim()))
}

impl Shell {
    /// Install the microphone factory. Registration does not query or open a device.
    pub fn with_microphone(mut self, request: Request) -> Self {
        self.dictation.request = Some(request);
        self
    }

    fn can_dictate(&self, cx: &Context<Self>) -> bool {
        !self.busy() && !self.drafts.attachments.loading() && !self.editor.read(cx).composing()
    }

    fn begin_dictation(&mut self, cx: &mut Context<Self>) {
        let Some(request) = self.dictation.request else {
            return;
        };
        if !self.can_dictate(cx) {
            return;
        }
        self.error = None;
        self.dictation.cancel();
        let service = self.service();
        self.dictation.settings.load_then(
            cx,
            |this| &mut this.dictation.settings,
            choose(service),
            move |this, cx| {
                let capture = match request() {
                    Ok(microphone) => microphone,
                    Err(error) => {
                        this.error = Some(failure(error));
                        return;
                    }
                };
                this.dictation.recording = Some(Clip {
                    capture,
                    start: None,
                    levels: VecDeque::from([0.; WAVE_BARS]),
                    _meter: cx.spawn(async move |owner, cx| {
                        loop {
                            let active = owner
                                .update(cx, |this, cx| this.sample(cx))
                                .unwrap_or(false);
                            if !active {
                                return;
                            }
                            Timer::after(SAMPLE_INTERVAL).await;
                        }
                    }),
                });
            },
        );
    }

    fn sample(&mut self, cx: &mut Context<Self>) -> bool {
        let Some(clip) = self.dictation.recording.as_mut() else {
            return false;
        };
        match clip.capture.level() {
            Ok(None) => return true,
            Ok(Some(level)) => {
                clip.start.get_or_insert_with(Instant::now);
                clip.levels.pop_front();
                clip.levels.push_back((level * 4.).clamp(0., 1.));
            }
            Err(error) => {
                self.dictation.cancel();
                self.error = Some(failure(error));
            }
        }
        cx.notify();
        self.dictation.active()
    }

    fn transcribe(&mut self, send: bool, cx: &mut Context<Self>) {
        let Some(clip) = self.dictation.recording.take() else {
            return;
        };
        let Some(settings) = self.dictation.settings.take() else {
            return;
        };
        let audio = match clip.capture.finish() {
            Ok(data) => data,
            Err(error) => {
                self.error = Some(failure(error));
                cx.notify();
                return;
            }
        };
        let service = self.service();
        let draft = self.editor.read(cx).value().to_owned();
        let attachments = self.drafts.attachments.revision();
        self.dictation.transcription.load_then(
            cx,
            |this| &mut this.dictation.transcription,
            async move {
                service
                    .transcribe_audio(transcription(settings, audio))
                    .await
            },
            move |this, cx| {
                let Some(response) = this.dictation.transcription.take() else {
                    return;
                };
                if response.text.trim().is_empty() {
                    this.error = Some(tt("Could not transcribe").into());
                    return;
                }
                let unchanged = this.editor.read(cx).value() == draft
                    && this.drafts.attachments.revision() == attachments;
                let inserted = this.editor.update(cx, |input, cx| {
                    let (range, text) = suffix(input.value(), &response.text);
                    input.replace(range, &text, cx)
                });
                if !inserted {
                    this.error = Some(tt("Could not transcribe").into());
                    return;
                }
                this.focus_composer = true;
                if send && unchanged {
                    this.send(cx);
                }
            },
        );
    }
}
