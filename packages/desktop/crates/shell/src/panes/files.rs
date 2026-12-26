//! Session-scoped file browser. Only server-listed entries can initiate reads.
mod actions;
mod navigation;
mod search;
mod tabs;
mod tree;
mod viewer;

use std::collections::HashMap;

use gpui::{AnyView, App, Context, Render, Window, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{Theme, column, pane, row};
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
            tabs: Default::default(),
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
    tabs: tabs::Tabs,
    content: Resource<ReadFileResponse>,
    lines: Vec<usize>,
    show_tree: bool,
}

impl Files {
    // Without a current local session, even a roots request must stay off the wire.
    fn local(&self) -> Option<bool> {
        self.ctx.local_info(|info| info.no_folder)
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
        self.tabs.paths.retain(|path| available(path));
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
        let theme = Theme::current();

        let frame = pane::frame().child(self.header(cx));
        let Some(private) = self.local() else {
            return frame.child(pane::empty("folder", tt("files.localSessionRequired"), ""));
        };
        if let Some(error) = self.roots.error() {
            return frame.child(pane::retry(
                if private {
                    tt("files.error.unavailable").to_owned()
                } else {
                    error.to_owned()
                },
                cx.listener(|this, _, _, cx| this.refresh(cx)),
            ));
        }
        let Some(roots) = self.roots.data() else {
            return frame.child(pane::loading());
        };
        if roots.roots.is_empty() {
            return frame.child(pane::empty("folder", tt("files.tree.empty"), ""));
        }
        frame
            .when(self.nav.invalid, |view| {
                view.child(pane::section(tt("files.error.unavailable")).text_color(theme.bad))
            })
            .child(
                div()
                    .flex()
                    .flex_row()
                    .min_h_0()
                    .flex_1()
                    .when_some(self.selected.as_deref(), |body, path| {
                        body.child(self.viewer(path, private, window, cx))
                    })
                    .when(self.show_tree, |body| {
                        let tree = if self.search.field.read(cx).value().trim().is_empty() {
                            self.tree(roots, private, cx)
                        } else {
                            self.results(cx)
                        };
                        body.child(
                            column()
                                .min_w_0()
                                .min_h_0()
                                .when(self.selected.is_some(), |tree| {
                                    tree.w(px(260.))
                                        .max_w(gpui::relative(0.5))
                                        .border_l_1()
                                        .border_color(theme.line)
                                })
                                .when(self.selected.is_none(), |tree| tree.flex_1())
                                .child(
                                    div()
                                        .flex_none()
                                        .p(px(8.))
                                        .border_b_1()
                                        .border_color(theme.line)
                                        .child(self.search.field.clone()),
                                )
                                .child(tree),
                        )
                    })
                    .when(!self.show_tree && self.selected.is_none(), |body| {
                        body.child(
                            row()
                                .flex_1()
                                .justify_center()
                                .text_color(theme.muted)
                                .child(tt("files.viewer.select")),
                        )
                    }),
            )
    }
}
