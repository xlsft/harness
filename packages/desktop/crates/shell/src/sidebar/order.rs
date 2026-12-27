//! Keep the manually moved prefix ahead of the default chronology.
//! Device storage holds only opaque keys and never an unscoped order.

use super::{
    Sidebar,
    groups::{Grouping, Section},
    index::Row,
};
use crate::{Shell, scope::AccountScope};
use harness_session::Catalog;
use harness_wire::harness::agent::v1::SessionInfo;
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    rc::Rc,
};

#[derive(Default)]
pub(super) struct Order {
    account: Option<AccountScope>,
    saved: BTreeMap<String, Vec<String>>,
    temporary: BTreeMap<String, Vec<String>>,
}

fn partition(pinned: bool) -> &'static str {
    if pinned { "pinned" } else { "regular" }
}

impl Order {
    fn scope(&self, mode: Grouping, section: &str) -> String {
        let name = mode.name();
        match self.account {
            Some(account) => account.key("sidebar-order", &[name, section]),
            None => format!("{name}:{section}"),
        }
    }

    fn id(&self, key: &str) -> String {
        match self.account {
            Some(account) => account.key("sidebar-item", &[key]),
            None => key.to_owned(),
        }
    }

    fn read(&self, scope: &str) -> Option<&Vec<String>> {
        if self.account.is_some() {
            self.saved.get(scope)
        } else {
            self.temporary.get(scope)
        }
    }

    fn rank<T>(&self, scope: &str, rows: &mut [T], id: impl Fn(&T) -> String) {
        let Some(saved) = self.read(scope) else {
            return;
        };
        let ranks: HashMap<_, _> = saved
            .iter()
            .enumerate()
            .map(|(i, key)| (key.as_str(), i))
            .collect();
        rows.sort_by_cached_key(|row| ranks.get(id(row).as_str()).copied().unwrap_or(usize::MAX));
    }

    pub(super) fn sort(
        &self,
        mode: Grouping,
        pins: &HashSet<String>,
        groups: &mut [(Section<'_>, Vec<&SessionInfo>)],
    ) {
        if (self.saved.is_empty() && self.temporary.is_empty()) || mode == Grouping::Flat {
            return;
        }
        // The pinned sessions heading is fixed. Group pins are their own independent list.
        let start = usize::from(
            groups
                .first()
                .is_some_and(|(section, _)| *section == Section::Pinned),
        );
        let groups = &mut groups[start..];
        let split = groups.partition_point(|(section, _)| pins.contains(section.key()));
        let (pinned, regular) = groups.split_at_mut(split);
        for (is_pin, groups) in [(true, pinned), (false, regular)] {
            self.rank(
                &self.scope(mode, partition(is_pin)),
                groups,
                |(section, _)| self.id(section.key()),
            );
        }
    }

    pub(super) fn family(
        &self,
        mode: Grouping,
        group: &str,
        parent: &str,
        items: &[&SessionInfo],
        positions: &mut [usize],
    ) -> Rc<str> {
        let key = format!("siblings:{}:{group}{parent}", group.len());
        if positions.len() > 1 && (!self.saved.is_empty() || !self.temporary.is_empty()) {
            self.rank(&self.scope(mode, &key), positions, |index| {
                self.id(&items[*index].id)
            });
        }
        key.into()
    }

    pub(super) fn place(
        &mut self,
        mode: Grouping,
        drag: &HistoryDrag,
        destination: &str,
        after: bool,
    ) -> bool {
        let keys = drag
            .rows
            .iter()
            .filter_map(|row| drag.sibling(row))
            .collect();
        let section = match &drag.kind {
            Kind::Group(pinned) => partition(*pinned),
            Kind::Session(family) => family.as_ref(),
        };
        self.reorder(
            self.scope(mode, section),
            keys,
            &drag.key,
            destination,
            after,
        )
    }

    fn reorder(
        &mut self,
        scope: String,
        mut siblings: Vec<&str>,
        source: &str,
        destination: &str,
        after: bool,
    ) -> bool {
        let Some(origin) = siblings.iter().position(|&key| key == source) else {
            return false;
        };
        let key = siblings.remove(origin);
        let Some(target) = siblings.iter().position(|&key| key == destination) else {
            return false;
        };
        let index = target + usize::from(after);
        if index == origin {
            return false;
        }
        siblings.insert(index, key);
        let mut ids: Vec<_> = siblings.into_iter().map(|key| self.id(key)).collect();
        let old: HashSet<_> = self.read(&scope).into_iter().flatten().collect();
        let retained = ids.iter().filter(|key| old.contains(*key)).count();
        // The virtual list can hide ranked siblings behind Show more.
        let visible: HashSet<_> = ids.iter().collect();
        let hidden: Vec<_> = self
            .read(&scope)
            .into_iter()
            .flatten()
            .filter(|id| !visible.contains(*id))
            .cloned()
            .collect();
        ids.truncate(retained.max(index + 1));
        ids.extend(hidden);
        if self.account.is_some() {
            self.saved.insert(scope, ids);
        } else {
            self.temporary.insert(scope, ids);
        }
        true
    }
}

impl Sidebar {
    pub(super) fn group_drag(&self, key: &str, sessions: &Catalog) -> HistoryDrag {
        HistoryDrag {
            key: key.to_owned(),
            kind: Kind::Group(self.pins.contains(key)),
            rows: self.history_rows(sessions),
        }
    }

    pub(crate) fn select_account(&mut self, account: Option<AccountScope>) {
        if self.order.account != account || account.is_none() {
            self.order.account = account;
            self.order.temporary.clear();
            self.history.invalidate();
        }
    }

    pub(crate) fn reset_account(&mut self) {
        let saved = std::mem::take(&mut self.order.saved);
        // The worker publishes the new account picker before the new agent profile.
        let accounts = self.accounts.take();
        *self = Self {
            accounts,
            // Group pins and the grouping mode are device preferences.
            pins: std::mem::take(&mut self.pins),
            grouping: self.grouping,
            ..Self::default()
        };
        self.order.saved = saved;
    }
}

pub(super) enum Kind {
    Group(bool),
    Session(Rc<str>),
}

impl HistoryDrag {
    pub(super) fn sibling<'a>(&self, row: &'a Row) -> Option<&'a str> {
        match (&self.kind, row) {
            (Kind::Group(pin), Row::Heading { key, pinned, .. })
                if key != Section::Pinned.key() && pinned == pin =>
            {
                Some(key)
            }
            (Kind::Session(from), Row::Session { id, family, .. }) if from == family => Some(id),
            _ => None,
        }
    }
}

pub(super) struct HistoryDrag {
    pub(super) key: String,
    pub(super) kind: Kind,
    pub(super) rows: Rc<Vec<Row>>,
}

impl Shell {
    /// Snapshot profile-local manual placements when the window closes.
    pub fn sidebar_order(&self) -> BTreeMap<String, Vec<String>> {
        self.sidebar.order.saved.clone()
    }

    /// Restore all account partitions before the initial catalog is displayed.
    pub fn set_sidebar_order(&mut self, saved: BTreeMap<String, Vec<String>>) {
        self.sidebar.order.saved = saved;
        self.sidebar.history.invalidate();
    }
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn grouping_is_a_device_choice_across_account_resets() {
        for mode in [Grouping::Directory, Grouping::Project, Grouping::Flat] {
            let mut sidebar = Sidebar {
                grouping: Grouping::from_name(mode.name()),
                ..Sidebar::default()
            };
            sidebar.reset_account();
            assert!(sidebar.grouping == mode);
        }
        assert!(Grouping::from_name("unknown") == Grouping::Directory);
    }

    fn account(server: &str) -> Option<AccountScope> {
        AccountScope::fixture(server, "test@example.test", None)
    }

    #[test]
    fn a_drag_started_before_reconnect_cannot_resolve_against_the_new_history() {
        let mut sidebar = Sidebar::default();
        let sessions = Catalog::new(vec![SessionInfo {
            id: "same".into(),
            cwd: "/work".into(),
            ..Default::default()
        }]);
        sidebar.select_account(account("https://one.test"));
        let drag = sidebar.group_drag("/work", &sessions);
        assert!(Rc::ptr_eq(&drag.rows, &sidebar.history_rows(&sessions)));
        sidebar.disconnect();
        sidebar.select_account(account("https://two.test"));
        assert!(!Rc::ptr_eq(&drag.rows, &sidebar.history_rows(&sessions)));
    }

    #[test]
    fn anonymous_placements_are_session_only_and_saved_keys_are_opaque() {
        let mut sidebar = Sidebar::default();
        for scope in [None, account("https://example.test")] {
            sidebar.select_account(scope);
            let order = &mut sidebar.order;
            let key = order.scope(Grouping::Directory, "regular");
            assert!(order.reorder(
                key.clone(),
                vec!["/work/a", "/work/b"],
                "/work/b",
                "/work/a",
                false
            ));
            assert_eq!(order.saved.is_empty(), scope.is_none());
            let mut rows = ["/work/a", "/work/b"];
            order.rank(&key, &mut rows, |id| order.id(id));
            assert_eq!(rows, ["/work/b", "/work/a"]);
            sidebar.disconnect();
            assert!(sidebar.order.temporary.is_empty());
        }
        assert!(sidebar.order.saved.keys().all(|k| k.len() == 64));
        assert!(
            sidebar
                .order
                .saved
                .values()
                .flatten()
                .all(|k| k.len() == 64)
        );
    }

    #[test]
    fn manual_prefix_survives_refresh_without_crossing_pins_accounts_or_modes() {
        let catalog = |extra: bool| {
            Catalog::new(
                ["a", "b", "c", "d"]
                    .into_iter()
                    .enumerate()
                    .map(|(index, key)| SessionInfo {
                        id: key.into(),
                        cwd: key.into(),
                        created_at: (4 - index).to_string(),
                        ..Default::default()
                    })
                    .chain(extra.then(|| SessionInfo {
                        id: "e".into(),
                        cwd: "e".into(),
                        created_at: "5".into(),
                        ..Default::default()
                    }))
                    .collect(),
            )
        };
        let labels = |sidebar: &Sidebar, extra| {
            sidebar
                .history_rows(&catalog(extra))
                .iter()
                .filter_map(|row| match row {
                    Row::Heading { key, .. } => Some(key.clone()),
                    _ => None,
                })
                .collect::<Vec<_>>()
        };
        let mut sidebar = Sidebar::default();
        sidebar.select_account(account("one"));
        sidebar.pins.insert("a".into());
        let drag = sidebar.group_drag("d", &catalog(false));
        assert!(!sidebar.order.place(sidebar.grouping, &drag, "a", true));
        assert!(!sidebar.order.place(sidebar.grouping, &drag, "c", true));
        assert!(sidebar.order.place(sidebar.grouping, &drag, "b", false));
        assert_eq!(labels(&sidebar, true), ["a", "d", "e", "b", "c"]);
        sidebar.grouping = Grouping::Project;
        assert_eq!(labels(&sidebar, true), ["a", "e", "b", "c", "d"]);
        sidebar.grouping = Grouping::Directory;
        sidebar.select_account(account("two"));
        assert_eq!(labels(&sidebar, true), ["a", "e", "b", "c", "d"]);
        sidebar.closed.insert("b".into());
        sidebar.folded.insert("c".into());
        sidebar.expanded.insert("d".into());
        sidebar.disconnect();
        sidebar.reset_account();
        sidebar.select_account(account("one"));
        assert!(sidebar.closed.is_empty());
        assert!(sidebar.folded.is_empty());
        assert!(sidebar.expanded.is_empty());
        assert!(sidebar.pins.contains("a"));
        assert_eq!(labels(&sidebar, true), ["a", "d", "e", "b", "c"]);
    }
}
