//! Only pane identifiers, the active pane and split geometry survive a restart.
use super::{Host, Layout, Pane, Tree};
use crate::scope::AccountScope;
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashSet};

pub(crate) type Sessions = BTreeMap<String, Value>;

impl Layout {
    fn key(scope: Option<AccountScope>, id: &str) -> Option<String> {
        scope
            .filter(|_| !id.is_empty())
            .map(|scope| scope.key("session-panes", &[id]))
    }

    pub(super) fn save(&self, stored: &mut Sessions, scope: Option<AccountScope>, id: &str) {
        let Some(key) = Self::key(scope, id) else {
            return;
        };
        if let Some(tree) = &self.tree {
            stored.insert(
                key,
                json!({"active": self.active.map(Pane::id), "tree": tree.encode()}),
            );
        } else {
            stored.remove(&key);
        }
    }
}

impl Host {
    pub(crate) fn snapshot(&self, selected: Option<&str>, scope: Option<AccountScope>) -> Sessions {
        let mut stored = self.sessions.clone();
        if let Some(id) = selected {
            self.layout.save(&mut stored, scope, id);
        }
        stored
    }

    pub(super) fn recall(&self, id: &str, scope: Option<AccountScope>) -> Option<Layout> {
        let saved = self.sessions.get(&Layout::key(scope, id)?)?;
        let mut seen = HashSet::new();
        let tree = Tree::restore(&saved["tree"], &mut seen, 0)?;
        let active = saved["active"]
            .as_str()
            .and_then(Pane::from_id)
            .filter(|pane| seen.contains(pane));
        let mut layout = Layout {
            tree: Some(tree),
            active,
            ..Layout::default()
        };
        if layout.active.is_none() {
            layout.active = layout.tabs().last().copied();
        }
        Some(layout)
    }
}

impl Tree {
    fn encode(&self) -> Value {
        match self {
            Self::Leaf(pane) => json!(pane.id()),
            Self::Split {
                row,
                share,
                first,
                second,
            } => {
                json!({"row":row,"share":share,"first":first.encode(),"second":second.encode()})
            }
        }
    }

    // Drop invalid leaves independently so an uninstalled pane cannot erase its neighbors.
    fn restore(saved: &Value, seen: &mut HashSet<Pane>, depth: usize) -> Option<Self> {
        if depth >= Pane::ALL.len() {
            return None;
        }
        if let Some(id) = saved.as_str() {
            let pane = Pane::from_id(id)?;
            return (!pane.is_page() && seen.insert(pane)).then_some(Self::Leaf(pane));
        }
        let row = saved["row"].as_bool()?;
        let share = saved["share"]
            .as_f64()
            .map(|value| value as f32)
            .filter(|value| *value > 0. && *value < 1.)
            .unwrap_or(0.5);
        let first = Self::restore(&saved["first"], seen, depth + 1);
        let second = Self::restore(&saved["second"], seen, depth + 1);
        match (first, second) {
            (Some(a), Some(b)) => Some(Self::Split {
                row,
                share,
                first: Box::new(a),
                second: Box::new(b),
            }),
            (a, b) => a.or(b),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use gpui::px;

    #[gpui::test]
    fn switching_host_with_reused_session_ids_clears_live_tabs_but_preserves_stored_splits(
        cx: &mut gpui::TestAppContext,
    ) {
        cx.update(|cx| {
            let server = "https://one.test";
            let email = "alice@example.test";
            let local = AccountScope::fixture(server, email, None);
            let remote = AccountScope::fixture(server, email, Some("remote"));
            let mut host = Host::new(cx);
            host.layout.show(Pane::Files, px(950.), &host.widths);
            host.switch(Some("chat"), Some("other"), local);
            host.layout.show(Pane::Tasks, px(950.), &host.widths);
            host.switch(Some("other"), None, local);
            host.clear();
            host.switch(None, Some("chat"), remote);
            assert!(host.active().is_none());
            host.layout.show(Pane::Browser, px(950.), &host.widths);
            host.switch(Some("chat"), Some("other"), remote);
            assert!(host.active().is_none());
            host.switch(Some("other"), None, remote);
            host.clear();
            host.switch(None, Some("chat"), local);
            assert_eq!(host.active(), Some(Pane::Files));
            host.switch(Some("chat"), Some("other"), local);
            assert_eq!(host.active(), Some(Pane::Tasks));
            assert_eq!(
                host.recall("chat", remote).unwrap().active,
                Some(Pane::Browser)
            );
        });
    }

    #[gpui::test]
    fn restart_preserves_active_and_background_layouts_only_for_their_owner(
        cx: &mut gpui::TestAppContext,
    ) {
        cx.update(|cx| {
            let server = "https://example.test";
            let email = "alice@example.test";
            let mut host = Host::new(cx);
            let scope = AccountScope::fixture(server, email, None);
            assert!(scope.is_some());
            host.layout.show(Pane::Browser, px(950.), &host.widths);
            host.layout.show(Pane::Files, px(950.), &host.widths);
            host.layout.tree.as_mut().unwrap().resize(1, 0.3);
            host.layout.expanded.insert(Pane::Files);
            host.switch(Some("private-session"), Some("other"), scope);
            host.layout.show(Pane::Tasks, px(950.), &host.widths);
            let snapshot = serde_json::to_string(&host.snapshot(Some("other"), scope)).unwrap();
            assert!(!snapshot.contains("private-session"));
            assert!(!snapshot.contains("example.test"));

            let mut reopened = Host::new(cx);
            reopened.sessions = serde_json::from_str(&snapshot).unwrap();
            let remote = AccountScope::fixture(server, email, Some("another-host"));
            let other = AccountScope::fixture(server, "other@example.test", None);
            let same_user = AccountScope::fixture("https://other.test", email, None);
            for identity in [None, remote, other, same_user] {
                assert!(reopened.recall("private-session", identity).is_none());
            }
            reopened.switch(None, Some("private-session"), scope);
            assert_eq!(reopened.layout.tabs(), [Pane::Browser, Pane::Files]);
            assert_eq!(reopened.active(), Some(Pane::Files));
            assert!(reopened.layout.expanded.is_empty());
            assert!(matches!(
                reopened.layout.tree.as_ref(),
                Some(Tree::Split {
                    row: false,
                    share: 0.3,
                    ..
                })
            ));
            reopened.switch(Some("private-session"), Some("other"), scope);
            assert_eq!(reopened.active(), Some(Pane::Tasks));
            reopened.layout.close(Pane::Tasks);
            reopened.switch(Some("other"), None, scope);
            reopened.clear();
            assert!(reopened.recall("other", scope).is_none());
            assert!(reopened.recall("private-session", scope).is_some());
        });
    }

    #[gpui::test]
    fn unknown_accounts_switch_locally_without_writing_or_reading_after_disconnect(
        cx: &mut gpui::TestAppContext,
    ) {
        cx.update(|cx| {
            let mut host = Host::new(cx);
            host.layout.show(Pane::Browser, px(950.), &host.widths);
            assert!(host.snapshot(Some("session"), None).is_empty());
            host.switch(Some("session"), Some("another"), None);
            assert!(host.sessions.is_empty());
            host.switch(Some("another"), Some("session"), None);
            assert_eq!(host.active(), Some(Pane::Browser));
            host.clear();
            host.switch(None, Some("session"), None);
            assert!(host.active().is_none());
        });
    }

    #[gpui::test]
    fn nested_geometry_keeps_the_selected_leaf_and_falls_back_when_it_disappears(
        cx: &mut gpui::TestAppContext,
    ) {
        cx.update(|cx| {
            let mut host = Host::new(cx);
            let scope = AccountScope::fixture("https://example.test", "alice@example.test", None);
            // Two columns fit in the first layout. Stack the third below Files.
            host.widths.insert(Pane::Tasks, px(700.));
            host.widths.insert(Pane::Files, px(700.));
            for pane in [Pane::Tasks, Pane::Files, Pane::Browser, Pane::Tasks] {
                host.layout.show(pane, px(1440.), &host.widths);
            }
            let root = host.layout.tree.as_mut().unwrap();
            root.resize(1, 0.45);
            root.resize(3, 0.65);
            let mut restored = Host::new(cx);
            restored.sessions = host.snapshot(Some("session"), scope);
            let layout = restored.recall("session", scope).unwrap();
            assert_eq!(layout.active, Some(Pane::Tasks));
            assert_eq!(layout.tabs(), [Pane::Tasks, Pane::Files, Pane::Browser]);
            let Tree::Split {
                row: true,
                share: 0.45,
                second,
                ..
            } = layout.tree.unwrap()
            else {
                panic!("expected horizontal split")
            };
            assert!(matches!(
                *second,
                Tree::Split {
                    row: false,
                    share: 0.65,
                    ..
                }
            ));
            let key = Layout::key(scope, "session").unwrap();
            restored.sessions.get_mut(&key).unwrap()["active"] = json!("removed-pane");
            assert_eq!(
                restored.recall("session", scope).unwrap().active,
                Some(Pane::Browser)
            );
        });
    }

    #[test]
    fn invalid_and_duplicate_branches_do_not_hide_valid_siblings() {
        let mut seen = HashSet::new();
        let saved = json!({
            "row":true,"share":2,
            "first":{"row":false,"first":"files","second":"files"},
            "second":{"row":false,"first":"obsolete","second":{"row":true,"first":"inbox","second":"browser"}}
        });
        let tree = Tree::restore(&saved, &mut seen, 0).unwrap();
        let mut tabs = vec![];
        tree.collect(&mut tabs);
        assert_eq!(tabs, [Pane::Files, Pane::Browser]);
        assert!(matches!(
            tree,
            Tree::Split {
                row: true,
                share: 0.5,
                ..
            }
        ));
    }
}
