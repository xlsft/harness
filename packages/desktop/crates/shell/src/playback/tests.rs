use super::*;
use gpui::TestAppContext;
use harness_actions::{Command, Query, StreamQuery};
use harness_wire::harness::agent::v1::{
    GetSpeechSettingsResponse, SpeechSettings, SynthesizeSpeechResponse,
};
use std::cell::Cell;

thread_local! {
    static OUTPUT: Cell<bool> = const { Cell::new(false) };
}

struct FakePlayer;
impl Output for FakePlayer {
    fn active(&self) -> bool {
        true
    }
}
impl Drop for FakePlayer {
    fn drop(&mut self) {
        OUTPUT.set(false);
    }
}

fn fake(source: Source) -> io::Result<Box<dyn Output>> {
    match source {
        Source::Audio(bytes) => assert_eq!(bytes, [1, 2, 3]),
        Source::System(text) => assert_eq!(text, "hello"),
    }
    OUTPUT.set(true);
    Ok(Box::new(FakePlayer))
}

#[gpui::test]
fn same_turn_cancels_lookup_and_replay_uses_only_new_audio(cx: &mut TestAppContext) {
    let (sender, requests) = async_channel::bounded(4);
    let service = Service::new(sender);
    cx.update(|cx| {
        install(fake, cx);
        toggle(service.clone(), "turn", "old", cx);
        assert!(loading(cx));
    });
    cx.run_until_parked();
    let Command::Query(Query::GetSpeechSettings(old)) = requests.try_recv().unwrap() else {
        panic!()
    };
    cx.update(|cx| {
        toggle(service.clone(), "turn", "old", cx);
        assert_eq!(active(cx), None);
        toggle(service.clone(), "turn", "**new**", cx);
    });
    cx.run_until_parked();
    assert!(old.reply.is_closed());
    let Command::Query(Query::GetSpeechSettings(read)) = requests.try_recv().unwrap() else {
        panic!()
    };
    read.reply
        .try_send(Ok(GetSpeechSettingsResponse {
            settings: Some(SpeechSettings {
                tts: Some(TtsSettings {
                    provider_id: "local".into(),
                    voice: "voice".into(),
                    ..Default::default()
                }),
                ..Default::default()
            }),
        }))
        .unwrap();
    cx.run_until_parked();
    let Command::Stream(StreamQuery::SynthesizeSpeech(synth)) = requests.try_recv().unwrap() else {
        panic!()
    };
    assert_eq!(synth.request.text, "new");
    assert_eq!(synth.request.voice, "voice");
    assert!(synth.request.plain_text);
    for (audio, done) in [(vec![1, 2], false), (vec![3], true)] {
        synth
            .reply
            .try_send(Ok(Some(SynthesizeSpeechResponse {
                audio,
                done,
                ..Default::default()
            })))
            .unwrap();
        cx.run_until_parked();
        assert_eq!(OUTPUT.get(), done);
    }
    cx.update(|cx| {
        assert_eq!(active(cx), Some("turn"));
        assert!(!loading(cx));
        stop(cx);
        assert!(!OUTPUT.get());
    });
}

#[gpui::test]
fn fallback_never_sends_text_to_an_unselected_provider(cx: &mut TestAppContext) {
    let (sender, requests) = async_channel::bounded(4);
    let service = Service::new(sender);
    cx.update(|cx| {
        install(fake, cx);
        start(
            service,
            Owner::Turn("turn".into()),
            "hello".into(),
            Some(TtsSettings::default()),
            cx,
        );
    });
    cx.run_until_parked();
    assert!(requests.is_empty());
    assert!(OUTPUT.get());
    cx.update(stop);
    assert!(!OUTPUT.get());
}

#[gpui::test]
fn interrupted_audio_is_never_played(cx: &mut TestAppContext) {
    let (sender, requests) = async_channel::bounded(4);
    cx.update(|cx| {
        install(fake, cx);
        start(
            Service::new(sender),
            Owner::Turn("turn".into()),
            "hello".into(),
            Some(TtsSettings {
                provider_id: "configured".into(),
                ..Default::default()
            }),
            cx,
        );
    });
    cx.run_until_parked();
    let Command::Stream(StreamQuery::SynthesizeSpeech(synth)) = requests.try_recv().unwrap() else {
        panic!()
    };
    synth
        .reply
        .try_send(Ok(Some(SynthesizeSpeechResponse {
            audio: vec![1],
            ..Default::default()
        })))
        .unwrap();
    synth.reply.try_send(Ok(None)).unwrap();
    cx.run_until_parked();
    assert!(!OUTPUT.get());
    cx.update(|cx| {
        assert_eq!(active(cx), None);
        assert!(error(cx).is_some());
    });
}

#[gpui::test]
fn preview_never_interrupts_a_turn_and_only_its_owner_can_cancel(cx: &mut TestAppContext) {
    use gpui::AppContext;
    let (sender, requests) = async_channel::bounded(4);
    let service = Service::new(sender);
    let owner = cx.new(|_| ());
    let unrelated = cx.new(|_| ());
    let settings = TtsSettings {
        provider_id: "local".into(),
        voice: "sample".into(),
        ..Default::default()
    };
    cx.update(|cx| {
        install(fake, cx);
        toggle(service.clone(), "turn", "hello", cx);
        preview(service.clone(), owner.entity_id(), settings.clone(), cx);
        assert_eq!(active(cx), Some("turn"));
        stop(cx);
        preview(service, owner.entity_id(), settings, cx);
    });
    cx.run_until_parked();
    let Command::Stream(StreamQuery::SynthesizeSpeech(call)) = requests.try_recv().unwrap() else {
        panic!()
    };
    assert_eq!(call.request.voice, "sample");
    assert_eq!(call.request.text, tt("speech.preview.sample"));
    cx.update(|cx| {
        close_preview(unrelated.entity_id(), cx);
        assert!(previewing(owner.entity_id(), cx));
        close_preview(owner.entity_id(), cx);
        assert!(!loading(cx));
    });
    cx.run_until_parked();
    assert!(call.reply.is_closed());
    assert!(!OUTPUT.get());
}
