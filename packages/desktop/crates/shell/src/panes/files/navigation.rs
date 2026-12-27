use std::{
    ops::RangeInclusive,
    path::{Component, Path},
};

use gpui::{Context, ListState, ScrollStrategy, UniformListScrollHandle};
use harness_wire::harness::agent::v1::FileRoot;

use super::Files;

#[derive(Default)]
pub(super) struct Navigation {
    pub pending: Option<(String, Option<RangeInclusive<usize>>)>,
    pub highlight: Option<RangeInclusive<usize>>,
    pub source: UniformListScrollHandle,
    pub wrapped: Option<ListState>,
    indent: Option<&'static str>,
    pub show_source: bool,
    pub reveal: Option<String>,
    pub tree: UniformListScrollHandle,
    pub invalid: bool,
}

fn parse_fragment(fragment: &str) -> Option<RangeInclusive<usize>> {
    let (first, last) = fragment.split_once('-').unwrap_or((fragment, fragment));
    let start = first.parse::<usize>().ok()?;
    let end = last.trim_start_matches('L').parse::<usize>().ok()?;
    (start > 0).then_some(start..=start.max(end))
}

impl Navigation {
    pub fn target(target: String) -> Self {
        let (path, lines) = match target.rsplit_once("#L") {
            Some((path, fragment)) if !path.is_empty() && parse_fragment(fragment).is_some() => {
                (path.to_owned(), parse_fragment(fragment))
            }
            _ => (target, None),
        };
        Self {
            pending: Some((path, lines)),
            ..Default::default()
        }
    }

    pub fn toggle_wrap(&mut self, count: usize) {
        self.wrapped = self
            .wrapped
            .is_none()
            .then(|| ListState::new(0, gpui::ListAlignment::Top, gpui::px(160.)));
        self.show_lines(count);
    }

    pub fn indent(&self) -> &'static str {
        self.indent.unwrap_or("    ")
    }

    pub fn set_indent(&mut self, indent: &'static str) {
        self.indent = Some(indent);
        if let Some(list) = &self.wrapped {
            list.reset(list.item_count());
        }
    }

    pub fn show_lines(&self, count: usize) {
        if let Some(wrapped) = &self.wrapped {
            wrapped.reset(count);
        }
        if let Some(range) = &self.highlight
            && *range.start() <= count
        {
            if let Some(wrapped) = &self.wrapped {
                wrapped.scroll_to_reveal_item(range.start() - 1);
                return;
            }
            self.source
                .scroll_to_item_strict(range.start() - 1, ScrollStrategy::Center);
        }
    }
}

pub(super) fn resolve<'a>(path: &str, roots: &'a [FileRoot]) -> Option<(String, &'a FileRoot)> {
    if path.is_empty()
        || path.starts_with("//")
        || path.starts_with(r"\\")
        || path.chars().any(char::is_control)
    {
        return None;
    }
    let path = Path::new(path);
    if path
        .components()
        .any(|component| matches!(component, Component::ParentDir))
    {
        return None;
    }
    let absolute = Path::new(&roots.first()?.path).join(path);
    if !absolute.is_absolute() {
        return None;
    }
    let root = roots
        .iter()
        .filter(|root| !root.missing && !root.path.is_empty() && absolute.starts_with(&root.path))
        .max_by_key(|root| root.path.len())?;
    Some((absolute.to_str()?.to_owned(), root))
}

pub(super) fn relative<'a>(path: &'a str, root: &'a FileRoot) -> &'a str {
    Path::new(path)
        .strip_prefix(&root.path)
        .ok()
        .and_then(|path| path.to_str())
        .filter(|path| !path.is_empty())
        .unwrap_or(&root.name)
}

impl Files {
    pub(super) fn jump(
        &mut self,
        path: String,
        directory: bool,
        lines: Option<RangeInclusive<usize>>,
        cx: &mut Context<Self>,
    ) {
        if self.local().is_none() {
            return;
        }
        let Some(roots) = self.roots.data() else {
            self.nav.pending = Some((path, lines));
            return;
        };
        let Some((path, root)) = resolve(&path, &roots.roots) else {
            self.nav.invalid = true;
            cx.notify();
            return;
        };
        let ancestors: Vec<_> = Path::new(&path)
            .ancestors()
            .skip(usize::from(!directory))
            .take_while(|parent| parent.starts_with(&root.path))
            .filter_map(Path::to_str)
            .filter(|folder| !self.expanded.contains_key(*folder))
            .map(str::to_owned)
            .collect();
        self.nav.invalid = false;
        self.nav.reveal = Some(path.clone());
        self.show_tree = true;
        for ancestor in ancestors.into_iter().rev() {
            self.list(ancestor, cx);
        }
        self.reveal_in_tree();
        if !directory {
            self.read(path, cx);
            self.nav.show_source |= lines.is_some();
            self.nav.highlight = lines;
            self.nav.show_lines(self.lines.len());
        }
        cx.notify();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_only_paths_inside_the_deepest_live_session_root() {
        let roots = ["/project", "/project/pkg", "/other"].map(|path| FileRoot {
            path: path.into(),
            ..Default::default()
        });
        let (path, root) = resolve("pkg/src/file.rs", &roots).unwrap();
        assert_eq!(path, "/project/pkg/src/file.rs");
        assert_eq!(relative(&path, root), "src/file.rs");
        assert_eq!(
            resolve("/other/test", &roots).unwrap().1.path,
            roots[2].path
        );
        for invalid in [
            "../private",
            "/project-other/file",
            "/project/../../etc",
            "//server/share",
            "",
        ] {
            assert!(resolve(invalid, &roots).is_none());
        }
    }

    #[test]
    fn wrapped_rows_follow_current_content_and_preserve_the_selected_indent() {
        let mut nav = Navigation::default();
        assert_eq!(nav.indent().len(), 4);
        nav.toggle_wrap(38);
        nav.set_indent("  ");
        assert_eq!(nav.wrapped.as_ref().unwrap().item_count(), 38);
        nav.show_lines(12);
        assert_eq!(nav.wrapped.as_ref().unwrap().item_count(), 12);
        nav.toggle_wrap(12);
        assert!(nav.wrapped.is_none());
        assert_eq!(nav.indent().len(), 2);
    }

    #[test]
    fn selection_accepts_inclusive_ranges_without_truncating_arbitrary_hash_names() {
        assert_eq!(
            Navigation::target("a#L9-L17".into()).pending,
            Some(("a".into(), Some(9..=17)))
        );
        assert_eq!(
            Navigation::target("a#L2".into()).pending,
            Some(("a".into(), Some(2..=2)))
        );
        assert_eq!(
            Navigation::target("a#Logo".into()).pending,
            Some(("a#Logo".into(), None))
        );
    }
}
