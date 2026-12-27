use super::*;

#[test]
fn normal_profile_ignores_shell_credentials() {
    let command = Auth::new("harness-client", "1.1.0").command("whoami");
    for key in [
        "HARNESS_ACCESS_TOKEN",
        "HARNESS_DEVICE_TOKEN",
        "HARNESS_SERVER_URL",
    ] {
        assert!(
            command
                .as_std()
                .get_envs()
                .any(|(name, value)| name == key && value.is_none()),
            "{key}"
        );
    }
}

#[test]
fn login_hint_preserves_the_base_path_but_rejects_credentials_and_parameters() {
    assert_eq!(
        server_hint(" https://server.test:8080/harness/// ").as_deref(),
        Some("https://server.test:8080/harness")
    );
    for candidate in [
        "https://user:password@server.test",
        "https://user@server.test",
        "https://server.test/?token=value",
        "https://server.test/#device",
        "https://server.\ntest",
        "\thttps://server.test",
        "https://server.test\\path",
        "https://@server.test",
        "https:///server.test",
        "https:server.test",
        "https:server.test/https://another.test",
        "https://server.test/two words",
        "file:///path",
        "",
    ] {
        assert!(server_hint(candidate).is_none());
    }
}

#[test]
fn switch_accepts_an_explicit_http_endpoint_or_defaults_a_bare_host_to_https() {
    assert_eq!(
        switch_server(" example.test:8443/base/// ").as_deref(),
        Some("https://example.test:8443/base")
    );
    assert_eq!(
        switch_server("http://localhost:3737").as_deref(),
        Some("http://localhost:3737")
    );
    for invalid in [
        "",
        "ftp://host.test",
        "//host.test",
        "user@example.test",
        "host.test?code=value",
        "host.test\\a",
    ] {
        assert!(switch_server(invalid).is_none());
    }
}

#[test]
fn theme_is_only_sent_to_the_selected_device_page() {
    let base = web_url("https://server.test").unwrap();
    for uri in [
        "https://idp.test/device",
        "https://server.test/oauth",
        "https://server.test/device#existing",
        "https://server.test:8443/device",
    ] {
        assert_eq!(
            verification_url(uri, &base, Some("scheme=dark"))
                .unwrap()
                .as_str(),
            uri
        );
    }
    for uri in [
        "file:///tmp/secret",
        "harness://focus",
        "https://user@server.test/device",
    ] {
        assert!(matches!(
            verification_url(uri, &base, None),
            Err(Error::InvalidUrl)
        ));
    }
}

#[cfg(unix)]
mod cli {
    use super::*;
    use std::{fs, os::unix::fs::PermissionsExt, time::Duration};
    use tempfile::TempDir;
    use tokio::{
        sync::oneshot,
        time::{sleep, timeout},
    };

    fn profile() -> (TempDir, Auth) {
        let home = tempfile::tempdir().unwrap();
        let script = home.path().join("client");
        fs::write(&script, include_bytes!("../test/fixtures/client.sh")).unwrap();
        fs::set_permissions(&script, fs::Permissions::from_mode(0o700)).unwrap();
        let auth = Auth::new(script, "1.1.0").with_home(home.path());
        (home, auth)
    }

    #[tokio::test]
    async fn sign_in_rejects_device_link_parameters_before_starting_login() {
        let (home, auth) = profile();
        for address in [
            "https://team.test/device?code=fixture",
            "https://team.test/#fixture",
        ] {
            let result = auth
                .login(address, None, |_, _| panic!("unexpected verification"))
                .await;
            assert!(matches!(result, Err(Error::InvalidUrl)));
        }
        fs::write(home.path().join("invalid_managed"), "").unwrap();
        assert!(matches!(
            auth.login("https://team.test", None, |_, _| panic!(
                "unexpected verification"
            ))
            .await,
            Err(Error::InvalidUrl)
        ));
    }

    #[tokio::test]
    async fn managed_policy_overrides_the_form_and_login_updates_the_profile() {
        let (home, auth) = profile();
        assert!(!auth.whoami().await.unwrap().signed_in);
        assert!(auth.machine().await.unwrap().server_url.is_empty());
        fs::write(home.path().join("managed"), "").unwrap();
        assert!(auth.machine().await.unwrap().disable_updates);
        let mut opened = false;
        auth.login("https://other.test", Some("scheme=dark"), |uri, code| {
            assert_eq!(
                uri,
                "https://managed.test/device?code=ABC#harness-theme=scheme=dark"
            );
            assert_eq!(code, "ABC");
            opened = true;
        })
        .await
        .unwrap();
        assert!(opened);
        let status = auth.whoami().await.unwrap();
        assert!(status.signed_in);
        assert_eq!(status.email.as_deref(), Some("user@example.org"));
        auth.logout().await.unwrap();
        assert!(!auth.whoami().await.unwrap().signed_in);
        assert!(matches!(auth.logout().await, Err(Error::Failed)));
    }

    #[tokio::test]
    async fn cancelled_login_releases_the_slot_and_terminates_the_process() {
        let (home, auth) = profile();
        let (sent, code) = oneshot::channel();
        {
            let mut login = std::pin::pin!(auth.login("https://wait.test/", None, |_, _| {
                sent.send(()).unwrap()
            }));
            tokio::select! {
                result = &mut login => panic!("login returned early: {result:?}"),
                received = code => received.unwrap(),
            }
            assert!(matches!(auth.logout().await, Err(Error::Busy)));
        }
        let pid = fs::read_to_string(home.path().join("pid")).unwrap();
        timeout(Duration::from_secs(3), async {
            while Command::new("kill")
                .args(["-0", pid.trim()])
                .stderr(Stdio::null())
                .status()
                .await
                .unwrap()
                .success()
            {
                sleep(Duration::from_millis(10)).await;
            }
        })
        .await
        .unwrap();
        assert!(!auth.whoami().await.unwrap().signed_in);
    }

    #[tokio::test]
    async fn failed_attempts_release_the_slot_and_keep_diagnostics_private() {
        let (_home, auth) = profile();
        let mut opened = false;
        let result = auth
            .login("https://expired.test", None, |_, _| opened = true)
            .await;
        assert!(opened && matches!(result, Err(Error::Expired)));
        for (server, expected) in [
            ("denied", Error::Denied),
            ("save", Error::Save),
            ("request", Error::Request),
            ("invalid", Error::Protocol),
        ] {
            let failure = auth
                .login(
                    &format!("https://{server}.test"),
                    None,
                    |_, _| unreachable!(),
                )
                .await
                .unwrap_err();
            assert_eq!(failure.to_string(), expected.to_string());
        }
        assert!(!auth.whoami().await.unwrap().signed_in);
    }

    #[tokio::test]
    async fn preserves_upgrade_information_and_detects_a_missing_terminal_event() {
        let (_home, auth) = profile();
        let Err(Error::Incompatible(upgrade)) = auth
            .login("https://upgrade.test", None, |_, _| unreachable!())
            .await
        else {
            panic!("expected an upgrade");
        };
        assert_eq!(upgrade.minimum, "1.2.0");
        assert!(!upgrade.saved);
        assert!(matches!(
            auth.login("https://crash.test", None, |_, _| unreachable!())
                .await,
            Err(Error::Protocol)
        ));
    }
}
