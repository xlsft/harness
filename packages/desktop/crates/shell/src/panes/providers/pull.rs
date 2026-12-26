use super::*;
use harness_input::Placeholder;

fn progress(frame: &agent::PullOllamaModelResponse, previous: u8) -> u8 {
    if frame.done {
        return 100;
    }
    if frame.total <= 0 {
        return previous;
    }
    let value = frame.completed.clamp(0, frame.total) as f64 / frame.total as f64;
    (100. * value).round() as u8
}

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
            status: tt("browser.preview.starting").into(),
            percent: 0,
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
        let owner = cx.weak_entity();
        let mut app = cx.to_async();
        self.mutate(
            async move {
                let mut stream = service.pull_ollama_model(request).await?;
                while let Some(frame) = stream.next().await? {
                    if frame.done {
                        return Ok(());
                    }
                    let _ = owner.update(&mut app, |this, cx| {
                        if let Some(Form::Pull {
                            status, percent, ..
                        }) = &mut this.form
                        {
                            *percent = progress(&frame, *percent);
                            *status = frame.status;
                            cx.notify();
                        }
                    });
                }
                Err(tt("providers.pull.interrupted").to_owned())
            },
            cx,
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn progress_carries_over_between_layers_and_caps_out_of_range_values() {
        let mut frame = agent::PullOllamaModelResponse {
            total: 3,
            completed: 2,
            ..Default::default()
        };
        assert_eq!(progress(&frame, 0), 67);
        frame.total = 0;
        assert_eq!(progress(&frame, 67), 67);
        frame.total = 1;
        assert_eq!(progress(&frame, 67), 100);
        frame.completed = -1;
        assert_eq!(progress(&frame, 100), 0);
        frame.done = true;
        assert_eq!(progress(&frame, 0), 100);
    }
}
