//! One cancellable channel shared by read-aloud and voice previews.

use std::{io, rc::Rc, time::Duration};

use gpui::{App, BorrowAppContext, EntityId, Global, Task, Timer};
use harness_actions::Service;
use harness_locales::tt;
pub use harness_markdown::speakable;
use harness_wire::harness::agent::v1::{SynthesizeSpeechRequest, TtsSettings};

// Provider streams concatenate to one playable file. Cap even streams lacking a final frame.
const MAX_AUDIO_BYTES: usize = 64 << 20;
const POLL_INTERVAL: Duration = Duration::from_millis(100);

/// The requested output of an explicit playback action.
pub enum Source {
    /// A complete voice recording synthesized by the selected provider.
    Audio(Vec<u8>),
    /// Plain text for a system voice when there is no configured provider.
    System(String),
}

/// Host-owned output. Drop must synchronously stop and release the current sound.
pub trait Output {
    /// Whether this sound is still playing.
    fn active(&self) -> bool;
}

type Start = fn(Source) -> io::Result<Box<dyn Output>>;

#[derive(PartialEq)]
enum Owner {
    Turn(String),
    Preview(EntityId),
}

struct Playing {
    owner: Owner,
    token: Rc<()>,
    output: Option<Box<dyn Output>>,
    _task: Task<()>,
}

/// Observe this global to redraw transcript controls and previews.
pub struct Playback {
    start: Start,
    current: Option<Playing>,
    failure: Option<(Owner, String)>,
}

impl Global for Playback {}

/// Register the host audio implementation once at startup.
pub fn install(start: Start, cx: &mut App) {
    cx.set_global(Playback {
        start,
        current: None,
        failure: None,
    });
}

fn current(cx: &App) -> Option<&Playing> {
    cx.try_global::<Playback>()?.current.as_ref()
}

/// Whether a native audio implementation is installed.
pub fn available(cx: &App) -> bool {
    cx.has_global::<Playback>()
}

/// Active turn, including time spent waiting for synthesis.
pub fn active(cx: &App) -> Option<&str> {
    match &current(cx)?.owner {
        Owner::Turn(id) => Some(id),
        Owner::Preview(_) => None,
    }
}

/// Whether the current request is still preparing audio.
pub fn loading(cx: &App) -> bool {
    current(cx).is_some_and(|p| p.output.is_none())
}

/// Last transcript error. Preview errors belong to the originating pane.
pub fn error(cx: &App) -> Option<&str> {
    match cx.try_global::<Playback>()?.failure.as_ref()? {
        (Owner::Turn(_), message) => Some(message),
        _ => None,
    }
}

/// Stop the current output and cancel any pending lookup or stream.
pub fn stop(cx: &mut App) {
    if available(cx) {
        cx.update_global::<Playback, _>(|state, _| {
            state.current = None;
            state.failure = None;
        });
    }
}

/// Toggle a reply. A different turn always replaces previous playback.
pub fn toggle(service: Service, id: &str, markdown: &str, cx: &mut App) {
    if active(cx) == Some(id) {
        stop(cx);
        return;
    }
    start(
        service,
        Owner::Turn(id.into()),
        speakable(markdown),
        None,
        cx,
    );
}

pub(crate) fn previewing(id: EntityId, cx: &App) -> bool {
    current(cx).is_some_and(|p| p.owner == Owner::Preview(id))
}

pub(crate) fn preview_error(id: EntityId, cx: &App) -> Option<&str> {
    let (owner, message) = cx.try_global::<Playback>()?.failure.as_ref()?;
    (*owner == Owner::Preview(id)).then_some(message)
}

pub(crate) fn close_preview(id: EntityId, cx: &mut App) {
    if previewing(id, cx) || preview_error(id, cx).is_some() {
        stop(cx);
    }
}

pub(crate) fn preview(service: Service, id: EntityId, settings: TtsSettings, cx: &mut App) {
    if previewing(id, cx) {
        stop(cx);
    } else if current(cx).is_none() {
        start(
            service,
            Owner::Preview(id),
            tt("speech.preview.sample").into(),
            Some(settings),
            cx,
        );
    }
}

fn start(
    service: Service,
    owner: Owner,
    text: String,
    settings: Option<TtsSettings>,
    cx: &mut App,
) {
    if !available(cx) {
        return;
    }
    stop(cx);
    if text.is_empty() {
        return;
    }
    let token = Rc::new(());
    let pending = token.clone();
    let task = cx.spawn(async move |cx| {
        let source = synthesize(service, text, settings).await;
        let started = cx.update_global::<Playback, _>(|state, _| {
            let Some(item) = state
                .current
                .as_mut()
                .filter(|item| Rc::ptr_eq(&pending, &item.token))
            else {
                return false;
            };
            match source.and_then(|source| {
                (state.start)(source).map_err(|_| tt("speech.playback.failed").to_owned())
            }) {
                Ok(output) => {
                    item.output = Some(output);
                    true
                }
                Err(message) => {
                    if let Some(playing) = state.current.take() {
                        state.failure = Some((playing.owner, message));
                    }
                    false
                }
            }
        });
        if !matches!(started, Ok(true)) {
            return;
        }
        loop {
            Timer::after(POLL_INTERVAL).await;
            let playing = cx.read_global::<Playback, _>(|state, _| {
                state
                    .current
                    .as_ref()
                    .filter(|item| Rc::ptr_eq(&pending, &item.token))
                    .and_then(|item| item.output.as_ref())
                    .is_some_and(|output| output.active())
            });
            if !matches!(playing, Ok(true)) {
                break;
            }
        }
        let _ = cx.update_global::<Playback, _>(|state, _| {
            if state
                .current
                .as_ref()
                .is_some_and(|item| Rc::ptr_eq(&pending, &item.token))
            {
                state.current = None;
            }
        });
    });
    cx.update_global::<Playback, _>(|state, _| {
        state.current = Some(Playing {
            owner,
            token,
            output: None,
            _task: task,
        });
    });
}

async fn synthesize(
    service: Service,
    text: String,
    settings: Option<TtsSettings>,
) -> Result<Source, String> {
    let settings = match settings {
        Some(settings) => settings,
        // A failed lookup can safely use the device voice without sending text to any provider.
        None => service
            .get_speech_settings(Default::default())
            .await
            .ok()
            .and_then(|response| response.settings)
            .and_then(|s| s.tts)
            .unwrap_or_default(),
    };
    if settings.provider_id.is_empty() || settings.provider_id == "browser" {
        return Ok(Source::System(text));
    }
    let request = SynthesizeSpeechRequest {
        text,
        plain_text: true,
        provider_id: settings.provider_id,
        model: settings.model,
        voice: settings.voice,
        speed: settings.speed,
    };
    let mut stream = service.synthesize_speech(request).await?;
    let mut audio = Vec::new();
    while let Some(frame) = stream.next().await? {
        if frame.audio.len() > MAX_AUDIO_BYTES - audio.len() {
            return Err(tt("speech.playback.tooLarge").into());
        }
        audio.extend_from_slice(&frame.audio);
        if frame.done {
            if audio.is_empty() {
                return Err(tt("speech.playback.failed").into());
            }
            return Ok(Source::Audio(audio));
        }
    }
    Err(tt("connection.error.closed").into())
}

#[cfg(test)]
mod tests;
