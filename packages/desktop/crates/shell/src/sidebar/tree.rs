use std::collections::{HashMap, HashSet};

use harness_wire::harness::agent::v1::SessionInfo;

/// One visible row in a history section. Only parents have a disclosure control.
pub(super) struct Entry<'a> {
    pub info: &'a SessionInfo,
    pub depth: usize,
    pub folded: Option<bool>,
}

/// Limit roots, keeping each visible family together. A missing parent may be
/// archived, pinned separately, filtered by search or in another directory.
pub(super) fn tree<'a>(
    items: &[&'a SessionInfo],
    folded: &HashSet<String>,
    limit: usize,
    mut order: impl FnMut(&'a str, &mut [usize]),
) -> (Vec<Entry<'a>>, bool) {
    let ids: HashSet<_> = items.iter().map(|info| info.id.as_str()).collect();
    let mut children = HashMap::<_, Vec<usize>>::new();
    let mut roots = Vec::new();
    for (index, info) in items.iter().enumerate() {
        let parent = info.parent_session_id.as_str();
        if !parent.is_empty() && parent != info.id && ids.contains(parent) {
            children.entry(parent).or_default().push(index);
        } else {
            roots.push(index);
        }
    }

    order("", &mut roots);
    for (&parent, children) in &mut children {
        order(parent, children);
    }

    let mut rows = Vec::new();
    let mut visited = vec![false; items.len()];
    let mut remaining = limit;
    let mut stack = Vec::new();
    // Walk unvisited cycles after the real roots. Mark folded descendants as
    // visited too, so they never reappear as unrelated top-level sessions.
    for root in roots.into_iter().chain(0..items.len()) {
        if visited[root] {
            continue;
        }
        if remaining == 0 {
            return (rows, true);
        }
        remaining -= 1;
        stack.push((root, 0, false));
        while let Some((index, depth, hidden)) = stack.pop() {
            if std::mem::replace(&mut visited[index], true) {
                continue;
            }
            let info = items[index];
            let descendants = children
                .get(info.id.as_str())
                .filter(|indices| indices.iter().any(|&next| !visited[next]));
            let collapsed = descendants.map(|_| folded.contains(&info.id));
            if !hidden {
                rows.push(Entry {
                    info,
                    depth,
                    folded: collapsed,
                });
            }
            if let Some(descendants) = descendants {
                let hidden = hidden || collapsed == Some(true);
                stack.extend(
                    descendants
                        .iter()
                        .rev()
                        .map(|&next| (next, depth + 1, hidden)),
                );
            }
        }
    }
    (rows, false)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn session(id: &str, parent: &str) -> SessionInfo {
        SessionInfo {
            id: id.into(),
            parent_session_id: parent.into(),
            ..Default::default()
        }
    }

    #[test]
    fn limit_counts_roots_and_keeps_visible_descendants_in_session_order() {
        let list = [
            session("child", "root"),
            session("root", ""),
            session("leaf", "child"),
            session("sibling", "root"),
            session("orphan", "pinned"),
        ];
        let refs = list.each_ref();
        let (rows, more) = tree(&refs, &HashSet::new(), 1, |_, _| {});
        assert!(more);
        assert_eq!(
            rows.iter()
                .map(|row| (row.info.id.as_str(), row.depth))
                .collect::<Vec<_>>(),
            [("root", 0), ("child", 1), ("leaf", 2), ("sibling", 1)]
        );
        let (rows, more) = tree(&refs, &HashSet::from(["root".into()]), 2, |_, _| {});
        assert!(!more);
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].folded, Some(true));
        assert_eq!(rows[1].info.id, "orphan");
        assert_eq!(rows[1].depth, 0);
    }

    #[test]
    fn cycles_terminate_without_duplicate_rows_or_leaking_folded_children() {
        let list = [session("a", "b"), session("b", "a"), session("c", "c")];
        let refs = list.each_ref();
        let (rows, more) = tree(&refs, &HashSet::new(), 3, |_, _| {});
        assert!(!more);
        assert_eq!(
            rows.iter()
                .map(|row| row.info.id.as_str())
                .collect::<Vec<_>>(),
            ["c", "a", "b"]
        );
        assert_eq!(rows[2].folded, None);
        let (rows, more) = tree(&refs, &HashSet::from(["a".into()]), 2, |_, _| {});
        assert!(!more);
        assert_eq!(rows.len(), 2);
    }
}
