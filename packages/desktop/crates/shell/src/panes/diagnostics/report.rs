use super::Diagnostics;
use gpui::{ClipboardItem, Context, Div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{Theme, button, column, pane, panel, row, spinner};
use harness_wire::harness::agent::v1::GetDiagnosticsRequest;
use std::path::{Component, Path};

#[derive(Clone, Copy)]
enum Export {
    Copy,
    Logs,
}

// A report names the local client's logs directory, never an executable or a URL.
fn valid_logs(path: &Path) -> bool {
    path.is_absolute()
        && path.file_name().is_some_and(|name| name == "logs")
        && path
            .components()
            .all(|part| !matches!(part, Component::ParentDir))
}

impl Diagnostics {
    fn export(&mut self, action: Export, cx: &mut Context<Self>) {
        if self.report.loading() {
            return;
        }
        self.copied = false;
        let service = self.ctx.service.clone();
        let executor = cx.background_executor().clone();
        self.report.load_then(
            cx,
            |this| &mut this.report,
            async move {
                let report = service
                    .get_diagnostics(GetDiagnosticsRequest {})
                    .await
                    .map_err(|_| tt("Could not load diagnostics").to_owned())?;
                match action {
                    Export::Copy if report.text.trim().is_empty() => {
                        Err(tt("Could not load diagnostics").to_owned())
                    }
                    Export::Logs => {
                        executor
                            .spawn(async move {
                                let path = Path::new(&report.logs_dir);
                                if !valid_logs(path)
                                    || !path.symlink_metadata().is_ok_and(|info| info.is_dir())
                                {
                                    return Err(tt("Could not open the logs folder").to_owned());
                                }
                                Ok(report)
                            })
                            .await
                    }
                    Export::Copy => Ok(report),
                }
            },
            move |this, cx| {
                let Some(report) = this.report.take() else {
                    return;
                };
                match action {
                    Export::Copy => {
                        cx.write_to_clipboard(ClipboardItem::new_string(report.text));
                        this.copied = true;
                    }
                    Export::Logs => cx.open_with_system(Path::new(&report.logs_dir)),
                }
            },
        );
    }

    pub(super) fn troubleshooting(&self, theme: Theme, cx: &Context<Self>) -> Div {
        let copy = if self.copied {
            tt("Copied")
        } else {
            tt("Copy diagnostics")
        };
        let controls = [
            ("copy-report", copy, Export::Copy),
            ("open-logs", tt("Open logs folder"), Export::Logs),
        ];
        let description = tt(
            "The client keeps a log on this machine. The diagnostics report has versions, sync and the tools each open session offers its model, without tokens or messages.",
        );
        let actions = row()
            .gap(px(8.))
            .flex_wrap()
            .children(controls.map(|(id, label, action)| {
                button(id, label, theme)
                    .disabled(self.report.loading())
                    .on_click(cx.listener(move |this, _, _, cx| this.export(action, cx)))
            }))
            .when(self.report.loading(), |view| {
                view.child(spinner("report", 14., theme.muted))
            });
        column()
            .flex_none()
            .gap(px(8.))
            .child(pane::section(tt("Troubleshooting"), theme))
            .child(
                panel(theme)
                    .p(px(16.))
                    .gap(px(12.))
                    .child(description)
                    .child(actions)
                    .when_some(self.report.error(), |view, message| {
                        view.child(pane::error(message.to_owned(), theme))
                    }),
            )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn logs_must_name_an_absolute_logs_directory() {
        assert!(valid_logs(&std::env::temp_dir().join("logs")));
        for path in [
            "logs",
            "https://example.org/logs",
            "../logs",
            "file:///tmp/logs",
        ] {
            assert!(!valid_logs(Path::new(path)));
        }
        assert!(!valid_logs(&std::env::temp_dir().join("other/../logs")));
        assert!(!valid_logs(&std::env::temp_dir().join("logs/a.log")));
    }
}
