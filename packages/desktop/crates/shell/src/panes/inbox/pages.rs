use harness_wire::harness::agent::v1::{
    InboxCount, InboxGroup, InboxItem, ListInboxRequest, ListInboxResponse,
};
use std::collections::{HashMap, HashSet};

pub(super) const GROUPS: [InboxGroup; 4] = [
    InboxGroup::NeedsInput,
    InboxGroup::Failed,
    InboxGroup::Finished,
    InboxGroup::Running,
];

#[derive(Default)]
pub(super) struct Pages {
    items: HashMap<InboxGroup, Vec<InboxItem>>,
    next: HashMap<InboxGroup, String>,
    counts: Vec<InboxCount>,
    seen: HashSet<String>,
    cursors: HashSet<(InboxGroup, String)>,
}

impl Pages {
    pub(super) fn add(&mut self, group: InboxGroup, page: ListInboxResponse) {
        if !page.counts.is_empty() {
            self.counts = page.counts;
        }
        let token = page.next_page_token;
        if token.is_empty() || !self.cursors.insert((group, token.clone())) {
            self.next.remove(&group);
        } else {
            self.next.insert(group, token);
        }
        self.items.entry(group).or_default().extend(
            page.items
                .into_iter()
                .filter(|item| self.seen.insert(item.session_id.clone())),
        );
    }

    pub(super) fn count(&self, group: InboxGroup) -> (i32, i32) {
        self.counts
            .iter()
            .find(|count| count.group() == group)
            .map(|count| (count.total, count.unread))
            .unwrap_or_else(|| (self.items.get(&group).map_or(0, Vec::len) as i32, 0))
    }

    pub(super) fn next(&self, filter: Option<InboxGroup>) -> Option<ListInboxRequest> {
        groups(filter).find_map(|group| {
            let token = self.next.get(&group).filter(|token| !token.is_empty())?;
            Some(ListInboxRequest {
                group: group as i32,
                page_token: token.clone(),
                ..Default::default()
            })
        })
    }

    pub(super) fn len(&self, filter: Option<InboxGroup>) -> usize {
        groups(filter)
            .filter_map(|group| self.items.get(&group))
            .filter(|items| !items.is_empty())
            .map(|items| items.len() + 1)
            .sum()
    }

    pub(super) fn row(
        &self,
        filter: Option<InboxGroup>,
        mut index: usize,
    ) -> Option<(InboxGroup, Option<&InboxItem>)> {
        for group in groups(filter) {
            let Some(items) = self.items.get(&group).filter(|items| !items.is_empty()) else {
                continue;
            };
            if index <= items.len() {
                return Some((group, index.checked_sub(1).map(|i| &items[i])));
            }
            index -= items.len() + 1;
        }
        None
    }
}

fn groups(filter: Option<InboxGroup>) -> impl Iterator<Item = InboxGroup> {
    GROUPS
        .into_iter()
        .filter(move |group| filter.is_none_or(|only| only == *group))
}
