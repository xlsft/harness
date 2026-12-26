use super::*;
use harness_input::Placeholder;

impl Providers {
    pub(super) fn start_pull(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.busy() || self.selected.is_none() {
            return;
        }
        let input = cx.new(|cx| {
            TextInput::single_line(
                Placeholder::Localized(|| tt("providers.pull.placeholder")),
                window,
                cx,
            )
        });
        self.form = Some(Form::Pull {
            _watch: cx.subscribe(&input, |_, _, _: &Changed, cx| cx.notify()),
            input,
        });
        cx.notify();
    }

    pub(super) fn pull(&mut self, model: String, cx: &mut Context<Self>) {
        if self.busy() || model.is_empty() {
            return;
        }
        let Some(provider_id) = self.selected.clone() else {
            return;
        };
        let request = agent::PullOllamaModelRequest { provider_id, model };
        let service = self.ctx.service.clone();
        self.transfer(
            async move { service.pull_ollama_model(request).await },
            |frame| Some((frame.done, frame.completed, frame.total, frame.status)),
            cx,
        )
    }
    pub(super) fn transfer_status(
        &self,
        name: String,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> Div {
        let (status, percent) = self
            .progress
            .as_ref()
            .map(|(text, value)| (text.as_str(), *value))
            .unwrap_or((tt("browser.preview.starting"), 0));
        harness_ui::column()
            .gap(px(6.))
            .child(pane::caption(name, status.to_owned(), theme))
            .child(harness_ui::download_progress(percent, theme))
            .child(self.cancel_transfer(theme, cx))
    }

    pub(super) fn transfer<T: 'static>(
        &mut self,
        request: impl Future<Output = Result<harness_actions::Stream<T>, String>> + 'static,
        decode: impl Fn(T) -> Option<(bool, i64, i64, String)> + 'static,
        cx: &mut Context<Self>,
    ) {
        self.progress = None;
        let owner = cx.weak_entity();
        let mut app = cx.to_async();
        self.mutate(
            async move {
                let mut stream = request.await?;
                while let Some(event) = stream.next().await? {
                    let Some((done, count, total, status)) = decode(event) else {
                        continue;
                    };
                    if done {
                        return Ok(());
                    }
                    let _ = owner.update(&mut app, |this, cx| {
                        let previous = this.progress.as_ref().map_or(0, |(_, percent)| *percent);
                        this.progress = Some((
                            status,
                            harness_ui::download_percent(count, total).unwrap_or(previous),
                        ));
                        cx.notify();
                    });
                }
                Err(tt("providers.pull.interrupted").to_owned())
            },
            cx,
        );
    }
}
