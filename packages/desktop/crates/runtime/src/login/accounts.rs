//! Device-local display metadata, independent of the current sidecar credentials.

use harness_actions::RecentAccount;
use harness_auth::{Status, server_hint};

const ACCOUNT_LIMIT: usize = 6;

/// Recent desktop identities, newest first. The server alone cannot distinguish accounts.
#[derive(Default)]
pub(super) struct RecentAccounts(pub(super) Vec<RecentAccount>);

impl RecentAccounts {
    pub(super) fn load(
        auth: &harness_auth::Auth,
        status: &Status,
        managed: bool,
    ) -> Vec<RecentAccount> {
        // Do not present stale identities as the signed-in account if whoami omitted a field.
        let mut accounts = Self::default();
        if !accounts.remember(status, None) {
            return Vec::new();
        }
        if let Ok(file) = harness_platform::Preferences::recent_accounts(auth.isolated_home())
            && let Ok(saved) = file.read::<Vec<RecentAccount>>()
        {
            accounts.0 = saved.unwrap_or_default();
            if accounts.remember(status, None) {
                let _ = file.write(&accounts.0);
            }
        }
        if managed {
            accounts.0.truncate(1);
        }
        accounts.0
    }

    /// Update the device history after sign-in. Return whether the file needs rewriting.
    pub(super) fn remember(&mut self, status: &Status, alias: Option<&str>) -> bool {
        if !status.signed_in || status.incompatible.is_some() {
            return false;
        }
        let Some(server) = status.server.as_deref().and_then(server_hint) else {
            return false;
        };
        let Some(email) = status
            .email
            .as_deref()
            .filter(|email| !email.trim().is_empty())
        else {
            return false;
        };
        // An absent branding response preserves the old alias. An explicit empty one clears it.
        let alias = alias.map(str::to_owned).or_else(|| {
            self.0
                .iter()
                .find(|item| item.server == server)
                .and_then(|item| item.alias.clone())
        });
        let current = RecentAccount {
            server,
            email: email.to_owned(),
            name: status.name.clone().unwrap_or_default(),
            alias,
        };
        let previous = std::mem::take(&mut self.0);
        self.0.push(current);
        for item in &previous {
            if self.0.len() == ACCOUNT_LIMIT {
                break;
            }
            if item.email.trim().is_empty()
                || server_hint(&item.server).as_deref() != Some(item.server.as_str())
                || self
                    .0
                    .iter()
                    .any(|other| other.server == item.server && other.email == item.email)
            {
                continue;
            }
            let mut retained = item.clone();
            if item.server == self.0[0].server {
                retained.alias.clone_from(&self.0[0].alias);
            }
            self.0.push(retained);
        }
        self.0 != previous
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn status(server: &str, email: &str) -> Status {
        Status {
            signed_in: true,
            server: Some(server.to_owned()),
            email: Some(email.to_owned()),
            name: Some("Example".into()),
            role: Some("admin".into()),
            device: Some("private device".into()),
            incompatible: None,
        }
    }

    #[test]
    fn identities_move_to_the_front_and_only_six_survive() {
        let mut accounts = RecentAccounts::default();
        for index in 0..7 {
            let account = status(
                "https://team.test/path/",
                &format!("user{index}@example.org"),
            );
            assert!(accounts.remember(&account, None));
        }
        let first = status("https://team.test/path", "user1@example.org");
        assert!(accounts.remember(&first, None));
        assert!(!accounts.remember(&first, None));
        assert_eq!(accounts.0.len(), 6);
        assert_eq!(accounts.0[0].email, "user1@example.org");
        assert_eq!(accounts.0[1].email, "user6@example.org");
        assert!(
            accounts
                .0
                .iter()
                .all(|item| item.email != "user0@example.org")
        );
    }

    #[test]
    fn branding_propagates_only_within_one_server_and_explicit_empty_clears_it() {
        let mut accounts = RecentAccounts::default();
        let first = status("https://one.test", "a@example.org");
        let second = status("https://one.test", "b@example.org");
        let other = status("https://two.test", "a@example.org");
        accounts.remember(&first, Some("Studio"));
        accounts.remember(&other, Some("Office"));
        accounts.remember(&second, None);
        assert_eq!(accounts.0[0].alias.as_deref(), Some("Studio"));
        accounts.remember(&first, Some(""));
        let aliases = accounts
            .0
            .iter()
            .map(|item| item.alias.as_deref())
            .collect::<Vec<_>>();
        assert_eq!(aliases, [Some(""), Some(""), Some("Office")]);
    }

    #[test]
    fn aliases_follow_the_full_endpoint_after_a_switch() {
        let mut accounts = RecentAccounts::default();
        let email = "user@example.org";
        for (server, alias) in [
            ("https://team.test/Alpha", "Main"),
            ("https://team.test/alpha", "Other"),
            ("http://team.test/Alpha", "Local"),
        ] {
            assert!(accounts.remember(&status(server, email), Some(alias)));
        }
        let target = harness_auth::switch_server(" team.test/Alpha/// ").unwrap();
        assert_eq!(target, "https://team.test/Alpha");
        assert!(accounts.remember(&status(&target, email), None));
        let aliases = accounts
            .0
            .iter()
            .map(|entry| entry.alias.as_deref())
            .collect::<Vec<_>>();
        assert_eq!(aliases, [Some("Main"), Some("Local"), Some("Other")]);
    }

    #[test]
    fn history_only_serializes_public_identity_fields_for_verified_servers() {
        let mut accounts = RecentAccounts::default();
        for server in [
            "",
            "https://name:pass@example.org",
            "https://example.org/?code=abc",
            "https://example.org/#token",
        ] {
            assert!(!accounts.remember(&status(server, "a@example.org"), None));
        }
        let mut account = status("https://example.org", "a@example.org");
        account.signed_in = false;
        assert!(!accounts.remember(&account, None));
        assert!(accounts.0.is_empty());
        account.signed_in = true;
        accounts.remember(&account, None);
        let home = tempfile::tempdir().unwrap();
        let file = harness_platform::Preferences::recent_accounts(Some(home.path())).unwrap();
        file.write(&accounts.0).unwrap();
        let saved = file.read::<Vec<RecentAccount>>().unwrap().unwrap();
        assert_eq!(saved.len(), 1);
        assert_eq!(saved[0].email, "a@example.org");
        let json =
            std::fs::read_to_string(home.path().join("desktop/recent-accounts.json")).unwrap();
        assert!(!json.contains("private device"));
        assert!(!json.contains("admin"));
    }
}
