use super::*;

#[test]
fn toggling_a_connection_keeps_options_and_omits_write_only_credentials() {
    let saved = TrackerConnection {
        id: "device".into(),
        provider: "custom".into(),
        auth: Token.into(),
        has_secret: true,
        enabled: true,
        options: [("tenant".into(), "demo".into())].into(),
        ..Default::default()
    };
    let mut update = actions::input(&saved);
    update.enabled = false;
    set_secret(&mut update, "");
    assert!(saved.enabled);
    assert_eq!(update.options, saved.options);
    assert_eq!(update.secret, None);
    assert_eq!(update.oauth_client_secret, None);
}

#[test]
fn editing_the_address_does_not_forward_saved_credentials() {
    let mut draft = TrackerConnectionInput {
        id: "saved".into(),
        auth: Password.into(),
        base_url: "https://original.example".into(),
        ..Default::default()
    };
    assert!(credential_notice(&draft, &draft.base_url, "").is_none());
    let changed = "https://new.example";
    assert!(credential_notice(&draft, changed, "  ").is_some());
    assert!(credential_notice(&draft, changed, "new value").is_none());
    for method in [Oauth, VcsConnection] {
        draft.auth = method.into();
        assert!(credential_notice(&draft, changed, "new value").is_some());
    }
}

#[test]
fn credentials_go_only_to_the_active_method() {
    for method in [Token, Password, EmailToken, Oauth, VcsConnection] {
        let mut draft = TrackerConnectionInput {
            auth: method.into(),
            ..Default::default()
        };
        set_secret(&mut draft, "test");
        assert_eq!(
            draft.secret.is_some(),
            matches!(method, Token | Password | EmailToken)
        );
        assert_eq!(draft.oauth_client_secret.is_some(), method == Oauth);
    }
}

#[test]
fn server_management_requires_an_administrator() {
    assert!(!Directory::Server(Default::default(), false).editable());
    assert!(Directory::Server(Default::default(), true).editable());
    assert!(Directory::Device(Default::default()).editable());
}
