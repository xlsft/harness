use super::*;

#[test]
fn transcription_extends_the_draft_with_one_undoable_edit() {
    for (draft, spoken, expected) in [
        ("", "  hello  ", "hello"),
        ("first", "second", "first second"),
        ("first\n  ", " second ", "first second"),
        ("語句", "text", "語句 text"),
    ] {
        let (range, replacement) = suffix(draft, spoken);
        let mut text = draft.to_owned();
        text.replace_range(range, &replacement);
        assert_eq!(text, expected);
    }
}

#[test]
fn the_provider_must_accept_wav_and_be_available_before_recording() {
    let mut settings = SttSettings {
        provider_id: "whisper".into(),
        ..Default::default()
    };
    let mut provider = SpeechProvider {
        id: settings.provider_id.clone(),
        kind: SpeechKind::Stt as i32,
        ..Default::default()
    };
    assert!(!supported(&settings, std::slice::from_ref(&provider)));
    provider.available = true;
    assert!(supported(&settings, std::slice::from_ref(&provider)));
    provider.input_mime_types = vec!["audio/webm".into()];
    assert!(!supported(&settings, std::slice::from_ref(&provider)));
    provider
        .input_mime_types
        .push("audio/wav;codecs=pcm".into());
    assert!(supported(&settings, std::slice::from_ref(&provider)));
    settings.provider_id = "browser".into();
    provider.id = settings.provider_id.clone();
    assert!(!supported(&settings, &[provider]));
}

#[test]
fn transcription_preserves_the_provider_chosen_before_capture() {
    let settings = SttSettings {
        provider_id: "whisper".into(),
        model: "small".into(),
        language: "en".into(),
    };
    let request = transcription(settings.clone(), vec![1, 2]);
    assert_eq!(request.provider_id, settings.provider_id);
    assert_eq!(request.language, settings.language);
    assert_eq!(request.model, settings.model);
    assert_eq!(request.mime_type, "audio/wav");
    assert_eq!(request.audio, [1, 2]);
}

#[test]
fn installing_or_cancelling_a_factory_does_not_open_a_device() {
    let mut state = Dictation {
        request: Some(|| panic!("A user action is required.")),
        ..Default::default()
    };
    state.cancel();
    assert!(!state.active());
    assert!(state.request.is_some());
}
