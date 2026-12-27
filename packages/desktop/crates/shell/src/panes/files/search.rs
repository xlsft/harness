use std::{cmp::Reverse, collections::HashSet, time::Duration};

use gpui::{Context, Div, Entity, Subscription, Timer, Window, div, prelude::*, px};
use harness_input::{Changed, Placeholder, Submit, TextInput};
use harness_locales::tt;
use harness_ui::{LoaderSize, Theme, icon, list_action, loading_mark, pane};
use harness_wire::harness::agent::v1::{
    FileKind, FileRoot, SuggestFilesRequest, SuggestFilesResponse,
};

use super::{
    Files, Resource,
    navigation::{relative, resolve},
};

const RESULT_LIMIT: usize = 200;
const SUGGEST_LIMIT: i32 = 100;
const DEBOUNCE: Duration = Duration::from_millis(150);

pub(super) struct Search {
    pub field: Entity<TextInput>,
    suggestions: Resource<SuggestFilesResponse>,
    _subscriptions: [Subscription; 2],
}

impl Search {
    pub fn new(window: &mut Window, cx: &mut Context<Files>) -> Self {
        let field = cx.new(|cx| {
            TextInput::single_line(
                Placeholder::Localized(|| tt("files.search.placeholder")),
                window,
                cx,
            )
        });
        let changed = cx.subscribe(&field, |this, _, _: &Changed, cx| this.suggest(cx));
        let submit = cx.subscribe_in(&field, window, |this, _, _: &Submit, window, cx| {
            if let Some(hit) = this.hits(cx).into_iter().next() {
                this.choose_hit(&hit, window, cx);
            }
        });
        Self {
            field,
            suggestions: Resource::default(),
            _subscriptions: [changed, submit],
        }
    }
}

struct Hit {
    path: String,
    directory: bool,
    label: String,
    score: i64,
}

fn score(query: &str, path: &str) -> Option<i64> {
    let base = path.rfind(['/', '\\']).map_or(0, |i| i + 1);
    let mut search = query.chars().peekable();
    let mut previous = None;
    let mut contiguous = false;
    let mut value = 0;
    for (index, ch) in path.char_indices() {
        if search.peek().is_none() {
            break;
        }
        let matched = ch.to_lowercase().next().as_ref() == search.peek();
        if matched {
            let boundary = previous.is_none_or(|before: char| {
                "/\\_-. ".contains(before) || before.is_lowercase() && ch.is_uppercase()
            });
            value += 1
                + 5 * i64::from(contiguous)
                + 4 * i64::from(boundary)
                + 2 * i64::from(index >= base);
            search.next();
        }
        previous = Some(ch);
        contiguous = matched;
    }
    if search.next().is_some() {
        return None;
    }
    if path[base..].to_lowercase().contains(query) {
        value += 10;
    }
    Some(value * 10 - path.chars().count() as i64)
}

fn ranked<'a>(
    query: &str,
    roots: &[FileRoot],
    paths: impl Iterator<Item = (&'a str, bool)>,
) -> Vec<Hit> {
    let mut seen = HashSet::new();
    let query = query.trim().to_lowercase();
    if query.is_empty() {
        return Vec::new();
    }
    let mut hits: Vec<_> = paths
        .filter_map(|(path, directory)| {
            let (path, root) = resolve(path.trim_end_matches(['/', '\\']), roots)?;
            let label = relative(&path, root);
            if path == root.path || !seen.insert(path.clone()) {
                return None;
            }
            let score = score(&query, label)?;
            Some(Hit {
                label: label.to_owned(),
                path,
                directory,
                score,
            })
        })
        .collect();
    hits.sort_by(|a, b| {
        (Reverse(a.score), &a.label, &a.path).cmp(&(Reverse(b.score), &b.label, &b.path))
    });
    hits.truncate(RESULT_LIMIT);
    hits
}

impl Files {
    fn suggest(&mut self, cx: &mut Context<Self>) {
        self.search.suggestions.clear();
        let query = self.search.field.read(cx).value().trim().to_owned();
        self.show_tree = true;
        cx.notify();
        if query.is_empty() || self.local().is_none() {
            return;
        }
        let ctx = self.ctx.clone();
        self.search
            .suggestions
            .load(cx, |this| &mut this.search.suggestions, async move {
                Timer::after(DEBOUNCE).await;
                ctx.service
                    .suggest_files(SuggestFilesRequest {
                        session_id: ctx.session_id,
                        query,
                        limit: SUGGEST_LIMIT,
                    })
                    .await
            });
    }

    fn hits(&self, cx: &Context<Self>) -> Vec<Hit> {
        let Some(roots) = self.roots.data() else {
            return Vec::new();
        };
        let loaded = self
            .expanded
            .values()
            .filter_map(Resource::data)
            .flat_map(|listing| &listing.entries)
            .filter_map(|entry| {
                super::tree::selectable(entry)
                    .map(|kind| (entry.path.as_str(), kind == FileKind::Directory))
            });
        let suggested = self
            .search
            .suggestions
            .data()
            .into_iter()
            .flat_map(|list| &list.paths)
            .map(|path| (path.as_str(), path.ends_with('/')));
        ranked(
            self.search.field.read(cx).value(),
            &roots.roots,
            loaded.chain(suggested),
        )
    }

    fn choose_hit(&mut self, hit: &Hit, window: &mut Window, cx: &mut Context<Self>) {
        self.search
            .field
            .update(cx, |field, cx| field.set_value("", window, cx));
        self.search.suggestions.clear();
        self.jump(hit.path.clone(), hit.directory, None, cx);
    }

    pub(super) fn results(&self, cx: &Context<Self>) -> Div {
        let theme = Theme::current();

        let hits = self.hits(cx);
        if hits.is_empty() {
            if self.search.suggestions.loading() {
                return pane::loading();
            }
            return pane::empty("search", tt("common.search.noResults"), "");
        }
        div().flex_1().min_h_0().child(
            pane::body("file-search")
                .gap(px(0.))
                .when(self.search.suggestions.loading(), |body| {
                    body.child(loading_mark("file-matches", LoaderSize::Compact))
                })
                .children(hits.into_iter().enumerate().map(|(index, hit)| {
                    list_action(pane::item(("file-match", index)))
                        .child(icon(
                            if hit.directory { "folder" } else { "file" },
                            14.,
                            theme.muted,
                        ))
                        .child(div().truncate().child(hit.label.clone()))
                        .on_click(
                            cx.listener(move |this, _, window, cx| {
                                this.choose_hit(&hit, window, cx)
                            }),
                        )
                })),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn search_deduplicates_loaded_and_suggested_paths_across_scoped_roots() {
        let roots = [FileRoot {
            path: "/repo".into(),
            ..Default::default()
        }];
        let results = ranked(
            "DOC",
            &roots,
            [
                ("/repo/nested/docs.md", false),
                ("docs/", true),
                ("/repo/docs", false),
                ("../docs", false),
                ("x/d_o_c/a", false),
            ]
            .into_iter(),
        );
        assert_eq!(results.len(), 3);
        assert_eq!(results[0].path, "/repo/docs");
        assert!(results[0].directory);
        assert_eq!(results[1].label, "nested/docs.md");
        assert_eq!(results[2].label, "x/d_o_c/a");
        assert!(score("doc", "abc").is_none());
    }
}
