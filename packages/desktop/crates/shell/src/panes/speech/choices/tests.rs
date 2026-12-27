use super::*;

#[test]
fn device_override_owns_voice_and_clearing_it_preserves_speed() {
    let settings = agent::SpeechSettings {
        device_tts: Some(agent::TtsSettings {
            provider_id: "piper".into(),
            voice: "one".into(),
            speed: 1.25,
            model: "local".into(),
        }),
        ..Default::default()
    };
    let voice = Field::Voice.patch(Kind::Tts, &settings, "two").unwrap();
    assert_eq!(voice.device_tts.unwrap().voice, "two");
    assert!(voice.synced_tts.is_none());
    let reset = Field::Device.patch(Kind::Tts, &settings, "").unwrap();
    assert_eq!(
        reset.device_tts.unwrap(),
        agent::TtsSettings {
            speed: 1.25,
            ..Default::default()
        }
    );
    assert_eq!(settings.device_tts.unwrap().voice, "one");
}

#[test]
fn synced_changes_are_explicit_and_require_a_server() {
    let mut settings = agent::SpeechSettings {
        synced_stt: Some(agent::SttSettings {
            provider_id: "old".into(),
            language: "ru".into(),
            model: "old-model".into(),
        }),
        ..Default::default()
    };
    assert!(Field::Synced.patch(Kind::Stt, &settings, "new").is_none());
    settings.synced_available = true;
    let patch = Field::Synced.patch(Kind::Stt, &settings, "new").unwrap();
    assert_eq!(
        patch,
        agent::UpdateSpeechSettingsRequest {
            synced_stt: Some(agent::SttSettings {
                provider_id: "new".into(),
                language: "ru".into(),
                model: String::new()
            }),
            ..Default::default()
        }
    );
    assert!(Field::Voice.patch(Kind::Stt, &settings, "voice").is_none());
    assert!(Field::Speed.patch(Kind::Tts, &settings, "NaN").is_none());
}
