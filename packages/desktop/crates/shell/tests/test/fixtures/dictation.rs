use super::replay::Replay;
use gpui::{TestAppContext, VisualTestContext, point, px};
use harness_actions::{Command, Query};
use harness_shell::Recording;
use harness_wire::harness::{
    agent::v1::{
        GetSpeechSettingsResponse, ListSpeechProvidersResponse, SpeechSettings, SttSettings,
        TranscribeAudioResponse,
    },
    speech::v1::{SpeechKind, SpeechProvider},
};

struct Silent;

impl Recording for Silent {
    fn level(&mut self) -> std::io::Result<Option<f32>> {
        Ok(Some(0.))
    }

    fn finish(self: Box<Self>) -> std::io::Result<Vec<u8>> {
        // Two silent mono PCM samples. No host recorder is installed in this window.
        Ok(b"RIFF\x28\0\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\x80\x3e\0\0\0\x7d\0\0\x02\0\x10\0data\x04\0\0\0\0\0\0\0".to_vec())
    }
}

pub fn open(cx: &mut TestAppContext) -> (Replay, &mut VisualTestContext) {
    let (app, cx) = Replay::configure(cx, |shell, _| {
        shell.with_microphone(|| Ok(Box::new(Silent)))
    });
    app.open(cx);
    app.finish(cx);
    (app, cx)
}

// All voice controls use the shared 28 px icon hit target with 4 px spacing.
pub fn press(cx: &mut VisualTestContext, from_right: usize) {
    let field = cx.debug_bounds("composer").unwrap();
    let target = point(
        field.right() - px(23. + from_right as f32 * 32.),
        field.center().y,
    );
    cx.simulate_click(target, Default::default());
    cx.run_until_parked();
}

pub fn start(app: &Replay, cx: &mut VisualTestContext) {
    press(cx, 1);
    let Ok(Command::Query(Query::GetSpeechSettings(settings))) = app.commands.try_recv() else {
        panic!("expected a provider check")
    };
    settings
        .reply
        .try_send(Ok(GetSpeechSettingsResponse {
            settings: Some(SpeechSettings {
                stt: Some(SttSettings {
                    provider_id: "whisper".into(),
                    ..Default::default()
                }),
                ..Default::default()
            }),
        }))
        .unwrap();
    cx.run_until_parked();
    let Ok(Command::Query(Query::ListSpeechProviders(list))) = app.commands.try_recv() else {
        panic!("expected speech providers")
    };
    list.reply
        .try_send(Ok(ListSpeechProvidersResponse {
            providers: vec![SpeechProvider {
                id: "whisper".into(),
                kind: SpeechKind::Stt as i32,
                available: true,
                ..Default::default()
            }],
            ..Default::default()
        }))
        .unwrap();
    cx.run_until_parked();
    assert!(app.commands.is_empty());
}

pub fn transcribe(app: &Replay, cx: &mut VisualTestContext, send: bool) {
    press(cx, usize::from(!send));
    let Ok(Command::Query(Query::TranscribeAudio(call))) = app.commands.try_recv() else {
        panic!("expected one clip")
    };
    assert_eq!(call.request.provider_id, "whisper");
    assert!(call.request.audio.starts_with(b"RIFF"));
    call.reply
        .try_send(Ok(TranscribeAudioResponse {
            text: "  spoken  ".into(),
            ..Default::default()
        }))
        .unwrap();
    cx.run_until_parked();
}
