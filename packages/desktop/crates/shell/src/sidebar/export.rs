//! Export a transcript from its owning agent, independently of the open session.
use std::path::PathBuf;

use gpui::{Context, Div, div, prelude::*};
use harness_locales::tt;
use harness_ui::{LoaderSize, Menu, Theme, icon_button, loading_mark, menu_item, row, tooltip};
use harness_wire::harness::agent::v1::{ExportFormat, ExportSessionRequest, ExportSessionResponse};

use crate::{Shell, panes::save_download, resource::Resource};

#[derive(Default)]
pub(super) struct Export {
    response: Resource<ExportSessionResponse>,
    destination: Resource<Option<PathBuf>>,
}

impl Export {
    fn busy(&self) -> bool {
        self.response.loading() || self.destination.loading()
    }
}

/// The service supplies a filename, never a local path or executable extension.
fn filename(name: &str, format: ExportFormat) -> &str {
    let (suffix, fallback) = match format {
        ExportFormat::Markdown => (".md", "session.md"),
        ExportFormat::Jsonl => (".jsonl", "session.jsonl"),
        ExportFormat::Unspecified => return "session",
    };
    let name = super::basename(name).trim();
    if name.starts_with('.')
        || name.contains(':')
        || name.chars().any(char::is_control)
        || !name.ends_with(suffix)
    {
        return fallback;
    }
    name
}

impl Shell {
    pub(super) fn export_actions(&self, menu: Menu, id: &str, cx: &Context<Self>) -> Menu {
        let formats = [
            (
                ExportFormat::Markdown,
                "session-export-markdown",
                tt("session.export.markdown"),
            ),
            (
                ExportFormat::Jsonl,
                "session-export-jsonl",
                tt("session.export.jsonl"),
            ),
        ];
        menu.separator()
            .items(formats.map(|(format, selector, label)| {
                let id = id.to_owned();
                menu_item(label)
                    .icon("download")
                    .debug_id(selector)
                    .disabled(self.sidebar.export.busy())
                    .on_click(
                        cx.listener(move |this, _, _, cx| this.export_session(&id, format, cx)),
                    )
            }))
    }

    fn export_session(&mut self, id: &str, format: ExportFormat, cx: &mut Context<Self>) {
        if self.sidebar.export.busy()
            || self.sessions.get(id).is_none_or(|session| session.archived)
        {
            return;
        }
        let request = ExportSessionRequest {
            session_id: id.to_owned(),
            format: format.into(),
        };
        let service = self.service();
        self.sidebar.export.destination.clear();
        self.sidebar.export.response.load_then(
            cx,
            |shell| &mut shell.sidebar.export.response,
            async move { service.export_session(request).await },
            move |shell, cx| {
                let Some(file) = shell.sidebar.export.response.take() else {
                    return;
                };
                let save = save_download(cx, filename(&file.name, format), file.content);
                shell.sidebar.export.destination.load(
                    cx,
                    |shell| &mut shell.sidebar.export.destination,
                    save,
                );
            },
        );
    }

    pub(crate) fn export_status(&self, cx: &Context<Self>) -> Option<Div> {
        let export = &self.sidebar.export;
        let theme = Theme::current();
        let status = row().flex_none().p_2().gap_2().min_w_0();
        let status = if export.busy() {
            return Some(
                status
                    .child(loading_mark("exporting", LoaderSize::Compact))
                    .child(tt("session.export.progress")),
            );
        } else if let Some(error) = export
            .response
            .error()
            .or_else(|| export.destination.error())
        {
            status.child(div().flex_1().text_color(theme.bad).child(error.to_owned()))
        } else {
            let path = export.destination.data()?.as_ref()?.clone();
            let label = path.display().to_string();
            status
                .child(tt("common.status.saved"))
                .child(
                    div()
                        .id("export-path")
                        .min_w_0()
                        .flex_1()
                        .truncate()
                        .tooltip(tooltip(label.clone()))
                        .child(label),
                )
                .child(
                    icon_button(
                        "export-reveal",
                        "folder",
                        tt("common.action.revealInFinder"),
                    )
                    .on_click(move |_, _, cx| cx.reveal_path(&path)),
                )
        };
        Some(status.child(
            icon_button("dismiss-export", "x", tt("common.action.dismiss")).on_click(cx.listener(
                |this, _, _, cx| {
                    this.sidebar.export = Export::default();
                    cx.notify();
                },
            )),
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn server_suggestions_are_local_plain_document_names() {
        assert_eq!(filename("../notes.md", ExportFormat::Markdown), "notes.md");
        assert_eq!(
            filename(r"C:\work\run.jsonl", ExportFormat::Jsonl),
            "run.jsonl"
        );
        for name in ["../.hidden.md", "run.md.app", "x:y.md", "bad\nname.md", ""] {
            assert_eq!(filename(name, ExportFormat::Markdown), "session.md");
        }
        assert_eq!(filename("run.md", ExportFormat::Jsonl), "session.jsonl");
    }
}
