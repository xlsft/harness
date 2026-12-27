//! Opaque local preference keys. Never serialize a user's email, endpoint or paths.
use harness_actions::RecentAccount;
use harness_wire::harness::agent::v1::InitializeResponse;
use sha2::{Digest, Sha256};

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) struct AccountScope([u8; 32]);

impl AccountScope {
    // The runtime validates the active account server in RecentAccounts::remember.
    // A profile's optional web URL may be shared by otherwise unrelated servers.
    pub(crate) fn resolve(
        account: Option<&RecentAccount>,
        profile: &InitializeResponse,
        host: Option<&str>,
    ) -> Option<Self> {
        let account = account?;
        if account.server.trim().is_empty()
            || account.email.trim().is_empty()
            || profile.user_email != account.email
            || host.is_some_and(|id| id.trim().is_empty())
        {
            return None;
        }
        Some(Self(
            digest(
                b"harness.desktop.account.v2",
                &[&account.server, &account.email, host.unwrap_or_default()],
            )
            .into(),
        ))
    }

    #[cfg(test)]
    pub(crate) fn fixture(server: &str, email: &str, host: Option<&str>) -> Option<Self> {
        let account = RecentAccount {
            server: server.into(),
            email: email.into(),
            name: String::new(),
            alias: None,
        };
        Self::resolve(
            Some(&account),
            &InitializeResponse {
                user_email: email.into(),
                ..Default::default()
            },
            host,
        )
    }

    pub(crate) fn key(&self, domain: &str, fields: &[&str]) -> String {
        let prefix = digest(&self.0, &[domain]);
        format!("{:x}", digest(&prefix, fields))
    }
}

// Length-prefixing keeps paths, names and arbitrary identifiers unambiguous.
fn digest(prefix: &[u8], parts: &[&str]) -> sha2::digest::Output<Sha256> {
    let mut hash = Sha256::new_with_prefix(prefix);
    for field in parts {
        hash.update((field.len() as u64).to_be_bytes());
        hash.update(field.as_bytes());
    }
    hash.finalize()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unknown_account_or_host_has_no_persistent_partition() {
        let profile = InitializeResponse {
            user_email: "alice@example.test".into(),
            web_url: "https://ui.test".into(),
            ..Default::default()
        };
        assert!(AccountScope::resolve(None, &profile, None).is_none());
        assert!(AccountScope::fixture(" ", "alice", None).is_none());
        assert!(AccountScope::fixture("https://one.test", " ", None).is_none());
        assert!(AccountScope::fixture("https://one.test", "alice", Some(" ")).is_none());
    }

    #[test]
    fn a_shared_or_missing_frontend_never_selects_another_servers_partition() {
        let mut profile = InitializeResponse {
            user_email: "alice@example.test".into(),
            web_url: "https://ui.test".into(),
            ..Default::default()
        };
        let mut account = RecentAccount {
            server: "https://one.test".into(),
            email: profile.user_email.clone(),
            name: String::new(),
            alias: None,
        };
        let first = AccountScope::resolve(Some(&account), &profile, None).unwrap();
        account.server = "https://two.test".into();
        let second = AccountScope::resolve(Some(&account), &profile, None).unwrap();
        assert!(first != second);
        profile.web_url.clear();
        assert!(AccountScope::resolve(Some(&account), &profile, None) == Some(second));
        profile.user_email = "bob@example.test".into();
        assert!(AccountScope::resolve(Some(&account), &profile, None).is_none());
    }

    #[test]
    fn branding_changes_do_not_move_drafts_between_endpoints() {
        let profile = InitializeResponse {
            user_email: "user@example.test".into(),
            ..Default::default()
        };
        let mut account = RecentAccount {
            server: "https://team.test/Alpha".into(),
            email: profile.user_email.clone(),
            name: String::new(),
            alias: Some("Team".into()),
        };
        let original = AccountScope::resolve(Some(&account), &profile, None).unwrap();
        account.alias = Some("Renamed".into());
        assert!(AccountScope::resolve(Some(&account), &profile, None) == Some(original));
        for server in ["https://team.test/alpha", "http://team.test/Alpha"] {
            account.server = server.into();
            assert!(AccountScope::resolve(Some(&account), &profile, None).unwrap() != original);
        }
    }

    #[test]
    fn partitions_are_stable_opaque_and_distinct() {
        let key = |url: &str, email: &str, host: Option<&str>, domain: &str, parts: &[&str]| {
            AccountScope::fixture(url, email, host)
                .unwrap()
                .key(domain, parts)
        };
        let expected = key("one", "alice", None, "pane", &["path", "to"]);
        assert_eq!(expected.len(), 64);
        assert!(expected.bytes().all(|byte| byte.is_ascii_hexdigit()));
        assert_eq!(expected, key("one", "alice", None, "pane", &["path", "to"]));
        assert_ne!(expected, key("two", "alice", None, "pane", &["path", "to"]));
        assert_ne!(expected, key("one", "bob", None, "pane", &["path", "to"]));
        assert_ne!(
            expected,
            key("one", "alice", Some("host"), "pane", &["path", "to"])
        );
        assert_ne!(
            expected,
            key("one", "alice", None, "group", &["path", "to"])
        );
        assert_ne!(expected, key("one", "alice", None, "pane", &["pa", "thto"]));
    }
}
