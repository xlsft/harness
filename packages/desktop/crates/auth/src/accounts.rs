//! Device-local display metadata, independent of the current sidecar credentials.

use crate::{Status, server_hint};
use serde::{Deserialize, Serialize};

const ACCOUNT_LIMIT: usize = 6;

/// Identity for the account picker. Never persist a full authentication response.
#[derive(Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct RecentAccount {
    pub server: String,
    pub email: String,
    #[serde(default)]
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alias: Option<String>,
}

/// Recent desktop identities, newest first. The server alone cannot distinguish accounts.
#[derive(Default, Serialize, Deserialize)]
#[serde(transparent)]
pub struct RecentAccounts(Vec<RecentAccount>);

impl RecentAccounts {
    /// Update the device history after sign-in. Return whether the file needs rewriting.
    pub fn remember(&mut self, status: &Status, alias: Option<&str>) -> bool {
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

    /// Return recent identities in picker order.
    pub fn entries(&self) -> &[RecentAccount] {
        &self.0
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
        assert_eq!(accounts.entries().len(), 6);
        assert_eq!(accounts.entries()[0].email, "user1@example.org");
        assert_eq!(accounts.entries()[1].email, "user6@example.org");
        assert!(
            accounts
                .entries()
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
        assert_eq!(accounts.entries()[0].alias.as_deref(), Some("Studio"));
        accounts.remember(&first, Some(""));
        let aliases = accounts
            .entries()
            .iter()
            .map(|item| item.alias.as_deref())
            .collect::<Vec<_>>();
        assert_eq!(aliases, [Some(""), Some(""), Some("Office")]);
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
        assert!(accounts.entries().is_empty());
        account.signed_in = true;
        accounts.remember(&account, None);
        assert_eq!(
            serde_json::to_value(&accounts).unwrap(),
            serde_json::json!([{"server": "https://example.org", "email": "a@example.org", "name": "Example"}])
        );
    }
}
