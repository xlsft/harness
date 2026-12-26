use super::*;

#[test]
fn serve_uses_the_signed_in_account_even_when_launched_from_a_shell() {
    let command = Supervisor::new("harness-client").command("test-token");
    for key in [
        "HARNESS_ACCESS_TOKEN",
        "HARNESS_DEVICE_TOKEN",
        "HARNESS_SERVER_URL",
    ] {
        assert!(
            command
                .get_envs()
                .any(|(name, value)| name == key && value.is_none()),
            "{key}"
        );
    }
}

#[test]
fn accepts_only_the_selected_loopback_listener() {
    for url in [
        "http://localhost:4444",
        "http://192.168.1.3:4444",
        "http://127.0.0.1:0",
        "http://127.0.0.1:65536",
        "http://127.0.0.1:4444@other.host",
        "http://127.0.0.1:4444/path",
        "https://127.0.0.1:4444",
    ] {
        let line = format!(
            "harness-client: serving AgentService on {url} (Connect over HTTP/1.1 and h2c)\n"
        );
        assert!(read_listener(line.as_bytes()).is_err(), "{url}");
    }
    let output = b"client started\nharness-client: serving AgentService on http://127.0.0.1:123 (Connect over HTTP/1.1 and h2c)\n";
    assert_eq!(read_listener(&output[..]).unwrap(), "http://127.0.0.1:123");
}

#[cfg(unix)]
fn fixture(home: &str) -> Supervisor {
    Supervisor::new(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/test/fixtures/sidecar.sh"
    ))
    .with_home(home)
}

#[cfg(unix)]
#[test]
fn reuses_live_child_and_rotates_credentials_after_exit() {
    let mut host = fixture("normal");
    let endpoint = host.endpoint().unwrap();
    assert_eq!(endpoint.url(), "http://127.0.0.1:43210");
    let first = endpoint.token().to_owned();
    assert!(first.bytes().all(|byte| byte.is_ascii_hexdigit()));
    assert_eq!(host.endpoint().unwrap().token(), first);
    let child = &mut host.running.as_mut().unwrap().child;
    child.kill().unwrap();
    child.wait().unwrap();
    assert_ne!(host.endpoint().unwrap().token(), first);
    host.stop().unwrap();
    assert!(host.running.is_none());
    host.stop().unwrap();
}

#[cfg(unix)]
#[test]
fn startup_failure_never_includes_child_output() {
    let mut host = fixture("fail");
    let Err(error) = host.endpoint() else {
        panic!("listener unexpectedly available")
    };
    assert_eq!(
        error.to_string(),
        "harness-client did not announce a listener"
    );
    assert!(host.running.is_none());
}

#[cfg(unix)]
#[test]
fn silent_child_hits_the_startup_deadline() {
    let host = fixture("silent");
    let Err(error) = host.start(Duration::from_millis(100)) else {
        panic!("missing timeout")
    };
    assert_eq!(error.kind(), io::ErrorKind::TimedOut);
}

#[test]
fn signed_out_is_distinct_from_a_transport_error() {
    let output = b"harness-client: not logged in; run `harness login <url>`\n";
    assert_eq!(
        read_listener(&output[..]).unwrap_err().kind(),
        io::ErrorKind::PermissionDenied
    );
}
