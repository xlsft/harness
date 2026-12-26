//! Session-scoped file browser. Only server-listed entries can initiate reads.
mod actions;
mod navigation;
mod search;
mod tree;
mod viewer;

use std::collections::HashMap;

use gpui::{AnyView, App, Context, Render, Window, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{Theme, icon_button, pane};
use harness_wire::harness::agent::v1::{
    ListFileRootsRequest, ListFileRootsResponse, ListFilesRequest, ListFilesResponse,
    ReadFileResponse,
};

use super::{PaneContext, resource::Resource};

pub(super) fn open(ctx: PaneContext, window: &mut Window, cx: &mut App) -> AnyView {
    cx.new(|cx| {
        let mut files = Files {
            search: search::Search::new(window, cx),
            nav: ctx
                .section
                .clone()
                .map(navigation::Navigation::target)
                .unwrap_or_default(),
            ctx,
            roots: Resource::default(),
            expanded: HashMap::new(),
            ignored: false,
            selected: None,
            content: Resource::default(),
            lines: Vec::new(),
            show_tree: true,
        };
        files.refresh(cx);
        files
    })
    .into()
}

struct Files {
    search: search::Search,
    ctx: PaneContext,
    nav: navigation::Navigation,
    roots: Resource<ListFileRootsResponse>,
    expanded: HashMap<String, Resource<ListFilesResponse>>,
    ignored: bool,
    selected: Option<String>,
    content: Resource<ReadFileResponse>,
    lines: Vec<usize>,
    show_tree: bool,
}

impl Files {
    // Without a current local session, even a roots request must stay off the wire.
    fn local(&self) -> Option<bool> {
        let session = self.ctx.session.as_ref()?.read().ok()?;
        let info = session.info()?;
        (!info.remote && !self.ctx.session_id.is_empty() && info.id == self.ctx.session_id)
            .then_some(info.no_folder)
    }

    fn refresh(&mut self, cx: &mut Context<Self>) {
        if self.local().is_none() {
            return;
        }
        let ctx = self.ctx.clone();
        self.roots.load_then(
            cx,
            |this| &mut this.roots,
            async move {
                ctx.service
                    .list_file_roots(ListFileRootsRequest {
                        session_id: ctx.session_id,
                    })
                    .await
            },
            |this, cx| this.reload_tree(cx),
        );
    }

    fn reload_tree(&mut self, cx: &mut Context<Self>) {
        let Some(roots) = self.roots.data() else {
            return;
        };
        let available = |path: &str| {
            roots
                .roots
                .iter()
                .any(|root| !root.missing && std::path::Path::new(path).starts_with(&root.path))
        };
        self.expanded.retain(|path, _| available(path));
        let mut paths: Vec<_> = self.expanded.keys().cloned().collect();
        if paths.is_empty()
            && let Some(first) = roots.roots.iter().find(|root| !root.missing)
        {
            paths.push(first.path.clone());
        }
        if let Some(path) = self.selected.clone() {
            if available(&path) {
                self.read(path, cx);
            } else {
                self.close(cx);
            }
        }
        for path in paths {
            self.list(path, cx);
        }
        if let Some((path, lines)) = self.nav.pending.take() {
            self.jump(path, false, lines, cx);
        }
    }

    fn list(&mut self, path: String, cx: &mut Context<Self>) {
        if self.local().is_none() {
            return;
        }
        let request = ListFilesRequest {
            session_id: self.ctx.session_id.clone(),
            path: path.clone(),
            show_ignored: self.ignored,
        };
        let service = self.ctx.service.clone();
        self.expanded.entry(path.clone()).or_default().load_then(
            cx,
            move |this| {
                this.expanded
                    .get_mut(&path)
                    .expect("a collapsed directory cancels its listing")
            },
            async move { service.list_files(request).await },
            |this, _| this.reveal_in_tree(),
        );
    }

    fn toggle(&mut self, path: String, cx: &mut Context<Self>) {
        if self.expanded.contains_key(&path) {
            self.expanded
                .retain(|child, _| !std::path::Path::new(child).starts_with(&path));
            cx.notify();
        } else {
            self.list(path, cx);
        }
    }
}

impl Render for Files {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::from_appearance(window.appearance());
        let frame = pane::frame(theme);
        let Some(private) = self.local() else {
            return frame.child(pane::empty(
                "folder",
                tt("files.localSessionRequired"),
                "",
                theme,
            ));
        };
        let controls = pane::toolbar(theme)
            .child(
                icon_button("tree", "list", tt("files.tree.toggle"), theme)
                    .selected(self.show_tree)
                    .disabled(self.selected.is_none())
                    .on_click(cx.listener(|this, _, _, cx| {
                        this.show_tree = !this.show_tree;
                        cx.notify();
                    })),
            )
            .child(div().flex_1().min_w_0().child(self.search.field.clone()))
            .child(
                icon_button("ignored", "filter", tt("files.tree.showIgnored"), theme)
                    .selected(self.ignored)
                    .on_click(cx.listener(|this, _, _, cx| {
                        this.ignored = !this.ignored;
                        for path in this.expanded.keys().cloned().collect::<Vec<_>>() {
                            this.list(path, cx);
                        }
                        cx.notify();
                    })),
            )
            .child(
                icon_button("refresh", "refresh", tt("common.action.refresh"), theme)
                    .disabled(self.roots.loading())
                    .on_click(cx.listener(|this, _, _, cx| this.refresh(cx))),
            );
        let frame = frame.child(controls);
        if let Some(error) = self.roots.error() {
            return frame.child(pane::retry(
                if private {
                    tt("files.error.unavailable").to_owned()
                } else {
                    error.to_owned()
                },
                theme,
                cx.listener(|this, _, _, cx| this.refresh(cx)),
            ));
        }
        let Some(roots) = self.roots.data() else {
            return frame.child(pane::loading(theme));
        };
        if roots.roots.is_empty() {
            return frame.child(pane::empty("folder", tt("files.tree.empty"), "", theme));
        }
        frame
            .when(self.nav.invalid, |view| {
                view.child(
                    pane::section(tt("files.error.unavailable"), theme).text_color(theme.bad),
                )
            })
            .when(self.show_tree, |frame| {
                let tree = if self.search.field.read(cx).value().trim().is_empty() {
                    self.tree(roots, private, theme, cx)
                } else {
                    self.results(theme, cx)
                };
                frame.child(tree.when(self.selected.is_some(), |tree| tree.max_h(px(240.))))
            })
            .when_some(self.selected.as_deref(), |frame, path| {
                frame.child(self.viewer(path, private, theme, window, cx))
            })
    }
}
