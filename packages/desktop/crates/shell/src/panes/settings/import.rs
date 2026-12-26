//! Discover and scan locally before applying any user-selected import.

mod choices;
mod folder;
mod preview;
mod run;

use super::{PaneContext, Resource};
use choices::{Choices, Preview, Request};
use gpui::{AnyView, App, Context, Div, Entity, Subscription, Window, div, prelude::*, px};
use harness_input::{Changed, Placeholder, Submit, TextInput};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, button, column, pane, row};
use harness_wire::harness::agent::v1::{
    self as agent, ClaudeImportSection as Section, ClaudeImportStatus as Status,
};
use run::Run;

struct Imports {
    ctx: PaneContext,
    sources: Resource<agent::ListImportSourcesResponse>,
    selected: Option<usize>,
    picker: Resource<Option<String>>,
    entry: Entity<TextInput>,
    _typed: Subscription,
    _submit: Subscription,
    folder: String,
    scan: Resource<Preview>,
    choices: Choices,
    run: Run,
    search: Entity<TextInput>,
    _watch: Subscription,
}

/// Each settings view owns its pending scan and stream.
pub(super) fn open(ctx: PaneContext, window: &mut Window, cx: &mut App) -> AnyView {
    cx.new(|cx: &mut Context<Imports>| {
        let search = cx.new(|cx| {
            TextInput::single_line(
                Placeholder::Localized(|| tt("common.action.search")),
                window,
                cx,
            )
        });
        let entry = cx.new(|cx| {
            TextInput::single_line(
                Placeholder::Localized(|| tt("settings.import.path")),
                window,
                cx,
            )
        });
        let mut imports = Imports {
            _typed: cx.subscribe(&entry, |_, _, _: &Changed, cx| cx.notify()),
            _submit: cx.subscribe(&entry, |this, _, _: &Submit, cx| this.manual(cx)),
            entry,
            ctx,
            sources: Resource::default(),
            selected: None,
            picker: Resource::default(),
            folder: String::new(),
            scan: Resource::default(),
            choices: Choices::default(),
            run: Run::default(),
            _watch: cx.subscribe(&search, |_, _, _: &Changed, cx| cx.notify()),
            search,
        };
        imports.discover(cx);
        imports
    })
    .into()
}

impl Imports {
    fn discover(&mut self, cx: &mut Context<Self>) {
        let service = self.ctx.service.clone();
        self.sources.load(cx, |this| &mut this.sources, async move {
            service.list_import_sources(Default::default()).await
        });
    }

    fn source(&self) -> Option<&agent::ImportSourceInfo> {
        self.sources.data()?.sources.get(self.selected?)
    }

    fn select(&mut self, index: Option<usize>, window: &mut Window, cx: &mut Context<Self>) {
        if self.run.busy() {
            return;
        }
        self.selected = index;
        self.picker.clear();
        self.entry
            .update(cx, |input, cx| input.set_value("", window, cx));
        self.folder.clear();
        self.search
            .update(cx, |input, cx| input.set_value("", window, cx));
        self.scan(cx);
    }

    fn scan(&mut self, cx: &mut Context<Self>) {
        if self.run.busy() {
            return;
        }
        self.run = Run::default();
        self.scan.clear();
        self.choices = Choices::default();
        cx.notify();
        let Some(source) = self.source() else { return };
        if self.folder.is_empty() && !source.user_level {
            return;
        }
        let service = self.ctx.service.clone();
        let folder = self.folder.clone();
        let screen = source.screen.clone();
        let source_id = source.id.clone();
        self.scan.load_then(
            cx,
            |this| &mut this.scan,
            async move {
                match screen.as_str() {
                    "claude-project" => service
                        .scan_project_import(agent::ScanProjectImportRequest { path: folder })
                        .await
                        .map(Preview::Project),
                    "claude-code" => service
                        .scan_claude_import(agent::ScanClaudeImportRequest {
                            claude_dir: (!folder.is_empty()).then_some(folder),
                        })
                        .await
                        .map(Preview::Claude),
                    _ => service
                        .scan_import_source(agent::ScanImportSourceRequest { source_id, folder })
                        .await
                        .map(Preview::Source),
                }
            },
            |this, _| {
                if let Some(scan) = this.scan.data() {
                    this.choices = Choices::initial(scan);
                }
            },
        );
    }

    fn sources(&self, theme: Theme, cx: &mut Context<Self>) -> Div {
        let mut body = column()
            .gap(px(8.))
            .child(pane::section(tt("settings.import.title"), theme));
        if let Some(error) = self.sources.error() {
            return body.child(pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.discover(cx)),
            ));
        }
        let Some(list) = self.sources.data() else {
            return body.child(pane::loading(theme));
        };
        if list.sources.is_empty() {
            return body.child(tt("settings.import.empty"));
        }
        for (index, source) in list.sources.iter().enumerate() {
            body = body.child(
                column()
                    .flex_none()
                    .gap(px(4.))
                    .child(
                        row()
                            .gap(px(6.))
                            .child(
                                button(("import-source", index), source.name.clone(), theme)
                                    .on_click(cx.listener(move |this, _, window, cx| {
                                        this.select(Some(index), window, cx)
                                    })),
                            )
                            .when(source.detected, |row| {
                                row.child(tt("settings.import.detected"))
                            }),
                    )
                    .child(
                        div()
                            .text_color(theme.muted)
                            .child(source.description.clone()),
                    ),
            );
        }
        body
    }

    fn form(&self, source: &agent::ImportSourceInfo, theme: Theme, cx: &mut Context<Self>) -> Div {
        let mut body = column().gap(px(8.)).child(
            row()
                .gap(px(6.))
                .child(
                    button("import-back", tt("common.action.back"), theme)
                        .disabled(self.run.busy())
                        .on_click(cx.listener(|this, _, window, cx| this.select(None, window, cx))),
                )
                .child(pane::caption(
                    source.name.clone(),
                    self.folder.clone(),
                    theme,
                )),
        );
        if self.run.started() {
            return body.child(self.report(theme, cx));
        }
        if source.folder_level || source.screen == "claude-code" {
            body = body.child(self.folder_controls(source, theme, cx));
            if self.dirty(cx) {
                return body;
            }
        }
        if let Some(error) = self.picker.error() {
            body = body.child(pane::error(error.to_owned(), theme));
        }
        if self.scan.loading() || self.picker.loading() {
            return body.child(pane::loading(theme));
        }
        if let Some(error) = self.scan.error() {
            return body.child(pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.scan(cx)),
            ));
        }
        if let Some(preview) = self.scan.data() {
            body = body
                .child(
                    button("import-rescan", tt("common.action.refresh"), theme)
                        .on_click(cx.listener(|this, _, _, cx| this.scan(cx))),
                )
                .child(self.preview(preview, theme, cx));
        }
        body
    }
}

impl Render for Imports {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::from_appearance(window.appearance());
        pane::body("settings-import", theme).child(match self.source() {
            Some(source) => self.form(source, theme, cx),
            None => self.sources(theme, cx),
        })
    }
}
