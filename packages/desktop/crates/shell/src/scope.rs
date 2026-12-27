//! Opaque local preference keys. Never serialize a user's email, endpoint or paths.
use harness_wire::harness::agent::v1::InitializeResponse;
use sha2::{Digest, Sha256};

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) struct AccountScope([u8; 32]);

impl AccountScope {
    pub(crate) fn resolve(profile: &InitializeResponse, host: Option<&str>) -> Option<Self> {
        if profile.web_url.trim().is_empty()
            || profile.user_email.trim().is_empty()
            || host.is_some_and(|id| id.trim().is_empty())
        {
            return None;
        }
        Some(Self(
            digest(
                b"harness.desktop.account.v1",
                &[
                    profile.web_url.as_str(),
                    profile.user_email.as_str(),
                    host.unwrap_or_default(),
                ],
            )
            .into(),
        ))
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
        let mut profile = InitializeResponse::default();
        assert!(AccountScope::resolve(&profile, None).is_none());
        profile.web_url = "https://example.test".into();
        assert!(AccountScope::resolve(&profile, None).is_none());
        profile.user_email = "user@example.test".into();
        assert!(AccountScope::resolve(&profile, Some(" ")).is_none());
        profile.web_url.clear();
        assert!(AccountScope::resolve(&profile, Some("host")).is_none());
    }

    #[test]
    fn partitions_are_stable_opaque_and_distinct() {
        let key = |url: &str, email: &str, host: Option<&str>, domain: &str, parts: &[&str]| {
            let profile = InitializeResponse {
                web_url: url.into(),
                user_email: email.into(),
                ..Default::default()
            };
            AccountScope::resolve(&profile, host)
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
