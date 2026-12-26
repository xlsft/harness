use std::env;

/// Only the local Go fixture can approve device codes during a smoke test.
pub(super) fn gateway() -> String {
    let url = env::var("HARNESS_SMOKE_GATEWAY").unwrap();
    assert!(
        url.strip_prefix("http://127.0.0.1:")
            .is_some_and(|port| port.parse::<u16>().is_ok_and(|port| port != 0))
    );
    url
}
