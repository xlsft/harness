//! A single bounded reader per run, cancelled by releasing its resource.

use super::*;
use preview::status;

enum Report {
    Source(agent::ImportSourceReport),
    Claude(agent::ClaudeImportReport),
    Project(agent::RunProjectImportResponse),
}

#[derive(Default)]
pub(super) struct Run {
    result: Resource<Report>,
    progress: Option<Progress>,
    completed: Vec<Completed>,
    cancelled: bool,
    streaming: bool,
}

enum Progress {
    Source(agent::ImportSourceProgress),
    Claude(agent::ClaudeImportProgress),
}

enum Completed {
    Source(agent::ImportSourceItem),
    Claude(agent::ClaudeImportItem),
}

impl Run {
    pub fn busy(&self) -> bool {
        self.result.loading()
    }
    pub fn started(&self) -> bool {
        self.busy()
            || self.cancelled
            || self.result.data().is_some()
            || self.result.error().is_some()
    }
    fn cancel(&mut self) {
        if self.streaming && self.busy() {
            self.result.cancel();
            self.cancelled = true;
        }
    }
}

impl Imports {
    pub(super) fn start(&mut self, cx: &mut Context<Self>) {
        if self.run.started() || self.picker.loading() {
            return;
        }
        let Some(request) = self
            .scan
            .data()
            .and_then(|p| self.choices.request(p, &self.folder))
        else {
            return;
        };
        let service = self.ctx.service.clone();
        let owner = cx.weak_entity();
        let mut app = cx.to_async();
        self.run.streaming = !matches!(request, Request::Project(_));
        self.run
            .result
            .load(cx, |this| &mut this.run.result, async move {
                macro_rules! follow {
                    ($stream:expr,$event:ident,$kind:ident) => {{
                        use agent::$event::Event;
                        let mut stream = $stream.await?;
                        while let Some(frame) = stream.next().await? {
                            match frame.event {
                                Some(Event::Report(report)) => return Ok(Report::$kind(report)),
                                Some(Event::Progress(mut progress)) => {
                                    let _ = owner.update(&mut app, |this, cx| {
                                        if let Some(item) = progress.item.take() {
                                            this.run.completed.push(Completed::$kind(item));
                                        }
                                        this.run.progress = Some(Progress::$kind(progress));
                                        cx.notify();
                                    });
                                }
                                None => continue,
                            }
                        }
                        Err(tt("settings.import.interrupted").to_owned())
                    }};
                }
                match request {
                    Request::Source(req) => follow!(
                        service.run_import_source(req),
                        run_import_source_response,
                        Source
                    ),
                    Request::Claude(req) => follow!(
                        service.run_claude_import(req),
                        run_claude_import_response,
                        Claude
                    ),
                    Request::Project(req) => {
                        service.run_project_import(req).await.map(Report::Project)
                    }
                }
            });
    }

    pub(super) fn report(&self, theme: Theme, cx: &mut Context<Self>) -> Div {
        let run = &self.run;
        let mut body = column().gap(px(6.));
        if run.busy() {
            body = body.child(pane::loading(theme));
            if let Some(progress) = &run.progress {
                let (done, total, current) = match progress {
                    Progress::Source(p) => (p.done, p.total, &p.current),
                    Progress::Claude(p) => (p.done, p.total, &p.current),
                };
                body = body.child(format!("{done}/{total} · {current}"));
            }
            return body.when(run.streaming, |v| {
                v.child(
                    button("import-cancel", tt("common.action.cancel"), theme).on_click(
                        cx.listener(|this, _, _, cx| {
                            this.run.cancel();
                            cx.notify();
                        }),
                    ),
                )
            });
        }
        body = body.child(
            button("import-again", tt("common.action.refresh"), theme)
                .on_click(cx.listener(|this, _, _, cx| this.scan(cx))),
        );
        macro_rules! row_item {
            ($item:expr,$name:expr) => {{
                body = body.child(div().child(format!(
                    "{} · {} {}",
                    $name,
                    status($item.status()),
                    $item.note
                )));
            }};
        }
        macro_rules! summary {
            ($report:expr,$manual:expr,$queued:expr) => {{
                body = body.child(format_tt(
                    "settings.import.summary",
                    &[
                        &$report.imported,
                        &$report.exists,
                        &$report.skipped,
                        &$report.errors,
                        &$manual,
                        &$queued,
                    ],
                ));
            }};
        }
        macro_rules! streamed {
            ($report:expr,$queued:expr) => {{
                if !$report.error.is_empty() {
                    body = body.child(pane::error($report.error.clone(), theme));
                }
                summary!($report, $report.manual, $queued);
                for item in &$report.items {
                    row_item!(item, item.name);
                }
            }};
        }
        match run.result.data() {
            Some(Report::Source(report)) => streamed!(report, 0),
            Some(Report::Claude(report)) => streamed!(report, report.queued),
            Some(Report::Project(report)) => {
                summary!(report, 0, 0);
                for item in &report.items {
                    row_item!(item, item.target);
                }
            }
            None => {
                if let Some(error) = run.result.error() {
                    body = body.child(pane::error(error.to_owned(), theme));
                }
                if run.cancelled {
                    body = body.child(tt("common.status.cancelled"));
                }
                for item in &run.completed {
                    match item {
                        Completed::Source(i) => row_item!(i, i.name),
                        Completed::Claude(i) => row_item!(i, i.name),
                    }
                }
            }
        }
        body
    }
}

#[cfg(test)]
#[path = "test/fixtures/run.rs"]
mod tests;
