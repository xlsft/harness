use std::{collections::HashMap, path::Path, rc::Rc};

use gpui::{AnyElement, Context, Div, Rgba, div, prelude::*, px, uniform_list};
use harness_locales::tt;
use harness_ui::{LoaderSize, Theme, icon, list_action, loading_mark, pane, tooltip};
use harness_wire::harness::agent::v1::{
    FileEntry, FileKind, FileRoot, GitFileStatus, ListFileRootsResponse, ListFilesResponse,
};

use super::{Files, Resource};

type Listings = HashMap<String, Resource<ListFilesResponse>>;

// Index the original messages so a large directory only allocates widgets for visible rows.
enum Node {
    Root(usize),
    Entry(Rc<str>, usize),
    Notice(Rc<str>),
}

fn flatten(roots: &[FileRoot], expanded: &Listings) -> Vec<(Node, usize)> {
    let mut rows = Vec::new();
    let mut stack: Vec<_> = (0..roots.len()).rev().map(|i| (Node::Root(i), 0)).collect();
    while let Some((node, depth)) = stack.pop() {
        let directory = match &node {
            Node::Root(i) => Some(&roots[*i])
                .filter(|root| !root.missing)
                .map(|root| root.path.as_str()),
            Node::Entry(parent, index) => expanded
                .get(parent.as_ref())
                .and_then(Resource::data)
                .and_then(|listing| listing.entries.get(*index))
                .filter(|entry| selectable(entry) == Some(FileKind::Directory))
                .map(|entry| entry.path.as_str()),
            Node::Notice(_) => None,
        };
        rows.push((node, depth));
        let Some(path) = directory else { continue };
        let Some(resource) = expanded.get(path) else {
            continue;
        };
        let parent = Rc::<str>::from(path);
        if resource.error().is_some()
            || resource
                .data()
                .is_some_and(|data| data.entries.is_empty() || data.truncated)
        {
            stack.push((Node::Notice(parent.clone()), depth + 1));
        }
        if let Some(listing) = resource.data() {
            for (i, entry) in listing.entries.iter().enumerate().rev() {
                // A malformed listing cannot create a cycle or jump to an unrelated path.
                if direct_child(path, entry) {
                    stack.push((Node::Entry(parent.clone(), i), depth + 1));
                }
            }
        }
    }
    rows
}

fn direct_child(directory: &str, entry: &FileEntry) -> bool {
    let path = Path::new(&entry.path);
    path.parent() == Some(Path::new(directory))
        && path
            .file_name()
            .is_some_and(|name| name == entry.name.as_str())
}

pub(super) fn selectable(entry: &FileEntry) -> Option<FileKind> {
    match entry.kind() {
        kind @ (FileKind::File | FileKind::Directory) if !entry.deleted => Some(kind),
        _ => None,
    }
}

fn git(status: GitFileStatus) -> Option<(&'static str, &'static str, Rgba)> {
    let theme = Theme::current();

    use GitFileStatus::*;
    Some(match status {
        Added => ("A", tt("files.status.added"), theme.ok),
        Modified => ("M", tt("files.status.modified"), theme.warn),
        Deleted => ("D", tt("files.status.deleted"), theme.bad),
        Untracked => ("U", tt("git.status.untracked"), theme.ok),
        Renamed => ("R", tt("files.status.renamed"), theme.ok),
        Conflicted => ("C", tt("git.status.conflicted"), theme.bad),
        Unspecified => return None,
    })
}

fn file_icon(entry: &FileEntry) -> (&'static str, Rgba) {
    let theme = Theme::current();

    if entry.kind() == FileKind::Symlink {
        return ("link", theme.muted);
    }
    let extension = Path::new(&entry.name)
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or_default();
    match extension.to_ascii_lowercase().as_str() {
        "md" | "markdown" | "mdx" => ("md", theme.text),
        "svg" | "png" | "jpg" | "jpeg" | "gif" | "webp" | "bmp" | "ico" | "avif" => {
            ("image", theme.pink)
        }
        "rs" | "py" | "js" | "ts" | "tsx" | "jsx" | "vue" | "go" | "json" | "toml" | "java"
        | "css" | "scss" | "xml" | "html" | "sh" | "c" | "cpp" | "h" | "proto" | "yml" | "yaml" => {
            ("code", theme.cyan)
        }
        _ => ("file", theme.muted),
    }
}

enum Item<'a> {
    Root(&'a FileRoot),
    Entry(&'a FileEntry),
}

impl Files {
    pub(super) fn reveal_in_tree(&mut self) {
        let Some(target) = &self.nav.reveal else {
            return;
        };
        let Some(roots) = self.roots.data() else {
            return;
        };
        let rows = flatten(&roots.roots, &self.expanded);
        let position = rows.iter().position(|(node, _)| match node {
            Node::Root(i) => roots.roots[*i].path == *target,
            Node::Entry(parent, index) => self
                .expanded
                .get(parent.as_ref())
                .and_then(Resource::data)
                .and_then(|listing| listing.entries.get(*index))
                .is_some_and(|entry| entry.path == *target),
            Node::Notice(_) => false,
        });
        if let Some(index) = position {
            self.nav
                .tree
                .scroll_to_item(index, gpui::ScrollStrategy::Center);
            self.nav.reveal = None;
        }
    }

    pub(super) fn tree(
        &self,
        roots: &ListFileRootsResponse,
        private: bool,
        cx: &mut Context<Self>,
    ) -> Div {
        let theme = Theme::current();

        let nodes = flatten(&roots.roots, &self.expanded);
        div().flex_1().min_h_0().p(px(4.)).child(
            uniform_list(
                "files-tree",
                nodes.len(),
                cx.processor(move |this, range: std::ops::Range<usize>, _, cx| {
                    range
                        .filter_map(|i| {
                            let (node, depth) = &nodes[i];
                            let base = pane::item(("file-entry", i))
                                .h(px(26.))
                                .gap(px(7.))
                                .pl(px(6. + 14. * (*depth).min(16) as f32));
                            let item = match node {
                                Node::Root(index) => {
                                    Item::Root(this.roots.data()?.roots.get(*index)?)
                                }
                                Node::Entry(parent, index) => Item::Entry(
                                    this.expanded
                                        .get(parent.as_ref())?
                                        .data()?
                                        .entries
                                        .get(*index)?,
                                ),
                                Node::Notice(parent) => {
                                    let resource = this.expanded.get(parent.as_ref())?;
                                    if let Some(error) = resource.error() {
                                        let path = parent.to_string();
                                        let label = if private {
                                            tt("files.error.unavailable").to_owned()
                                        } else {
                                            error.to_owned()
                                        };
                                        return Some(
                                            list_action(base)
                                                .child(icon("refresh", 13., theme.bad))
                                                .child(tt("common.action.retry"))
                                                .child(
                                                    div()
                                                        .truncate()
                                                        .text_color(theme.bad)
                                                        .child(label.clone()),
                                                )
                                                .tooltip(tooltip(label))
                                                .on_click(cx.listener(move |this, _, _, cx| {
                                                    this.list(path.clone(), cx)
                                                }))
                                                .into_any_element(),
                                        );
                                    }
                                    let label = if resource.data()?.truncated {
                                        tt("files.tree.truncated")
                                    } else {
                                        tt("files.tree.empty")
                                    };
                                    return Some(
                                        base.text_color(theme.muted)
                                            .child(label)
                                            .into_any_element(),
                                    );
                                }
                            };
                            Some(this.tree_item(item, base, private, cx))
                        })
                        .collect()
                }),
            )
            .track_scroll(self.nav.tree.clone())
            .size_full(),
        )
    }

    fn tree_item(
        &self,
        item: Item<'_>,
        base: gpui::Stateful<Div>,
        private: bool,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let theme = Theme::current();

        let (name, path, kind) = match item {
            Item::Root(root) => (
                if private {
                    tt("workspace.folder.none")
                } else {
                    root.name.as_str()
                },
                &root.path,
                (!root.missing).then_some(FileKind::Directory),
            ),
            Item::Entry(entry) => (entry.name.as_str(), &entry.path, selectable(entry)),
        };
        let directory = kind == Some(FileKind::Directory) || matches!(item, Item::Root(_));
        let selected = self.selected.as_ref() == Some(path);
        let mut view = base
            .when(selected, |v| {
                v.bg(theme.raised).border_l_2().border_color(theme.accent)
            })
            .tooltip(tooltip(if private {
                name.to_owned()
            } else {
                path.clone()
            }));
        if directory {
            let listing = self.expanded.get(path);
            view = if listing.is_some_and(Resource::loading) {
                view.child(loading_mark("loading", LoaderSize::Compact))
            } else {
                view.child(icon(
                    if listing.is_some() { "down" } else { "right" },
                    12.,
                    theme.muted,
                ))
            };
            view = view.child(icon("folder", 14., theme.muted));
        } else if let Item::Entry(entry) = item {
            let (glyph, color) = file_icon(entry);
            view = view.child(div().w(px(12.))).child(icon(glyph, 14., color));
        }
        view = view.child(div().flex_1().min_w_0().truncate().child(name.to_owned()));
        match item {
            Item::Root(root) if root.missing => {
                return view
                    .text_color(theme.muted)
                    .child(tt("files.tree.missingFolder"))
                    .into_any_element();
            }
            Item::Entry(entry) => {
                view = view.when(entry.ignored || entry.deleted, |v| v.opacity(0.6));
                if let Some((letter, label, color)) = git(entry.git_status()) {
                    view = view.child(
                        div()
                            .id("status")
                            .text_color(color)
                            .text_size(px(10.5))
                            .child(letter)
                            .tooltip(tooltip(label)),
                    );
                }
            }
            _ => {}
        }
        let deleted = matches!(item, Item::Entry(entry) if entry.deleted);
        if kind.is_some() || deleted {
            view = view.child(self.actions(path, directory, deleted, cx));
        }
        let path = path.clone();
        match kind {
            Some(FileKind::Directory) => list_action(view)
                .on_click(cx.listener(move |this, _, _, cx| this.toggle(path.clone(), cx))),
            Some(FileKind::File) => list_action(view).on_click(cx.listener(
                move |this, event: &gpui::ClickEvent, _, cx| {
                    this.read(path.clone(), cx);
                    if event.click_count() == 2 {
                        this.tabs.pin(path.clone(), true);
                        cx.notify();
                    }
                },
            )),
            _ => view.text_color(theme.disabled),
        }
        .into_any_element()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn navigation_accepts_only_immediate_children_with_matching_names() {
        let mut entry = FileEntry {
            name: "main.rs".into(),
            path: "/project/src/main.rs".into(),
            ..Default::default()
        };
        assert!(direct_child("/project/src", &entry));
        assert!(!direct_child("/project", &entry));
        assert!(!direct_child("/project/s", &entry));
        entry.path = "/project/src/../secret".into();
        assert!(!direct_child("/project/src", &entry));
        entry.path = "/project/src/secret".into();
        assert!(!direct_child("/project/src", &entry));
    }

    #[test]
    fn only_server_resolved_symlinks_to_existing_files_and_folders_can_open() {
        let mut entry = FileEntry {
            symlink: true,
            ..Default::default()
        };
        for kind in [FileKind::Symlink, FileKind::Other, FileKind::Unspecified] {
            entry.kind = kind.into();
            assert_eq!(selectable(&entry), None);
        }
        for kind in [FileKind::File, FileKind::Directory] {
            entry.kind = kind.into();
            assert_eq!(selectable(&entry), Some(kind));
        }
        entry.deleted = true;
        assert_eq!(selectable(&entry), None);
    }

    #[gpui::test]
    fn only_expanded_roots_show_children_and_truncation(cx: &mut gpui::TestAppContext) {
        let roots = [
            FileRoot {
                path: "/repo".into(),
                ..Default::default()
            },
            FileRoot {
                path: "/extra".into(),
                missing: true,
                ..Default::default()
            },
        ];
        let pane = cx.new(|cx| {
            let mut expanded = Listings::new();
            expanded.entry("/repo".into()).or_default().load(
                cx,
                |expanded: &mut Listings| expanded.get_mut("/repo").unwrap(),
                async {
                    Ok(ListFilesResponse {
                        path: "/repo".into(),
                        entries: vec![FileEntry {
                            name: "x".into(),
                            path: "/repo/x".into(),
                            kind: FileKind::File.into(),
                            ..Default::default()
                        }],
                        truncated: true,
                    })
                },
            );
            expanded
        });
        cx.run_until_parked();
        pane.update(cx, |expanded, _| {
            let rows = flatten(&roots, expanded);
            assert!(matches!(
                rows.as_slice(),
                [
                    (Node::Root(0), 0),
                    (Node::Entry(_, 0), 1),
                    (Node::Notice(_), 1),
                    (Node::Root(1), 0)
                ]
            ));
            expanded.clear();
            assert_eq!(flatten(&roots, expanded).len(), 2);
        });
    }
}
