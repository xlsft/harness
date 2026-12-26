use super::*;
use gpui::{Entity, Subscription};
use harness_input::{Confirmation, Placeholder, TextInput};

#[derive(Default)]
pub(super) struct Download {
    pub(super) operation: Resource<()>,
    pub(super) percent: u8,
}

pub(super) enum Form {
    Key {
        input: Entity<TextInput>,
        _watch: Subscription,
    },
    RemoveKey(Confirmation),
    Delete {
        id: String,
        confirmation: Confirmation,
    },
}

impl Form {
    fn valid(&self, cx: &App) -> bool {
        match self {
            Self::Key { input, .. } => {
                !input.read(cx).composing() && !input.read(cx).value().trim().is_empty()
            }
            Self::RemoveKey(confirmation) | Self::Delete { confirmation, .. } => {
                confirmation.valid(cx)
            }
        }
    }

    pub(super) fn controls(&self, busy: bool, theme: Theme, cx: &Context<Speech>) -> Div {
        let (warning, field, label) = match self {
            Self::Key { input, .. } => (
                tt("speech.keys.saveWarning"),
                pane::field(tt("speech.keys.placeholder"), input.clone(), theme),
                tt("common.action.save"),
            ),
            Self::RemoveKey(confirmation) => (
                tt("speech.keys.removeWarning"),
                confirmation.field(theme),
                tt("speech.keys.remove"),
            ),
            Self::Delete { confirmation, .. } => (
                tt("providers.remove.localModelWarning"),
                confirmation.field(theme),
                tt("common.action.delete"),
            ),
        };
        column()
            .flex_none()
            .gap(px(8.))
            .child(div().text_color(theme.warn).child(warning))
            .child(field)
            .child(
                row()
                    .gap(px(6.))
                    .child(
                        button("cancel", tt("common.action.cancel"), theme)
                            .disabled(busy)
                            .on_click(cx.listener(|this, _, _, cx| {
                                this.form = None;
                                cx.notify();
                            })),
                    )
                    .child(
                        button("apply", label, theme)
                            .disabled(busy || !self.valid(cx))
                            .on_click(cx.listener(|this, _, _, cx| this.submit(cx))),
                    ),
            )
    }
}

impl Speech {
    pub(super) fn admin(&self, provider: &SpeechProvider) -> bool {
        provider.location() == Location::Global
            && self
                .providers
                .data()
                .is_some_and(|list| list.can_manage_global)
    }

    pub(super) fn edit_key(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(provider) = self.current().filter(|p| self.admin(p)) else {
            return;
        };
        self.form = Some(if provider.api_key_set {
            Form::RemoveKey(Confirmation::new(provider.display_name.clone(), window, cx))
        } else {
            let input = cx.new(|cx| {
                TextInput::password(
                    Placeholder::Localized(|| tt("speech.keys.placeholder")),
                    window,
                    cx,
                )
            });
            Form::Key {
                _watch: cx.observe(&input, |_, _, cx| cx.notify()),
                input,
            }
        });
        cx.notify();
    }

    pub(super) fn delete(&mut self, id: &str, window: &mut Window, cx: &mut Context<Self>) {
        let Some(model) = self
            .selected_model(id)
            .filter(|m| m.installed && !m.downloading)
        else {
            return;
        };
        self.form = Some(Form::Delete {
            id: id.into(),
            confirmation: Confirmation::new(model.display_name.clone(), window, cx),
        });
        cx.notify();
    }

    fn selected_model(&self, id: &str) -> Option<&agent::LocalSpeechModel> {
        let provider = self.current().filter(|p| p.location() == Location::Local)?;
        self.models(&provider.id).find(|m| m.id == id)
    }

    fn submit(&mut self, cx: &mut Context<Self>) {
        if self.change.loading() || self.providers.loading() || self.models.loading() {
            return;
        }
        let Some(provider) = self.current() else {
            return;
        };
        let Some(form) = self.form.as_ref().filter(|f| f.valid(cx)) else {
            return;
        };
        let service = self.service.clone();
        let provider_id = provider.id.clone();
        match form {
            Form::Key { input, .. } if self.admin(provider) && !provider.api_key_set => {
                let request = speech::SetProviderKeyRequest {
                    provider_id,
                    api_key: input.read(cx).value().trim().into(),
                    ..Default::default()
                };
                self.apply(
                    async move { service.set_provider_key(request).await.map(drop) },
                    cx,
                );
            }
            Form::RemoveKey(confirmation)
                if self.admin(provider)
                    && provider.api_key_set
                    && confirmation.target() == provider.display_name =>
            {
                let request = speech::ClearProviderKeyRequest { provider_id };
                self.apply(
                    async move { service.clear_provider_key(request).await.map(drop) },
                    cx,
                );
            }
            Form::Delete { id, confirmation }
                if self.selected_model(id).is_some_and(|m| {
                    m.installed && !m.downloading && m.display_name == confirmation.target()
                }) =>
            {
                let request = agent::DeleteSpeechModelRequest { id: id.clone() };
                self.apply(
                    async move { service.delete_speech_model(request).await.map(drop) },
                    cx,
                );
            }
            _ => {}
        }
    }

    fn apply(
        &mut self,
        operation: impl Future<Output = Result<(), String>> + 'static,
        cx: &mut Context<Self>,
    ) {
        self.change.load_then(
            cx,
            |this| &mut this.change,
            operation,
            |this, cx| {
                this.form = None;
                this.selected = None;
                this.adding = false;
                this.catalog(cx);
            },
        );
    }

    pub(super) fn resume(&mut self, cx: &mut Context<Self>) {
        let Some(models) = self.models.data() else {
            return;
        };
        // The sidecar continues transfers across navigation. Reattach only to live downloads.
        let ids = models
            .models
            .iter()
            .filter(|m| m.downloading && m.kind() != Kind::Unspecified)
            .map(|m| m.id.clone())
            .collect::<Vec<_>>();
        for id in ids {
            self.start(id, cx);
        }
    }

    pub(super) fn download(&mut self, id: &str, cx: &mut Context<Self>) {
        if self
            .selected_model(id)
            .is_some_and(|m| !m.installed && !m.unsupported)
        {
            self.start(id.to_owned(), cx);
        }
    }

    fn start(&mut self, id: String, cx: &mut Context<Self>) {
        let download = self.downloads.entry(id.clone()).or_default();
        if download.operation.loading() {
            return;
        }
        download.percent = 0;
        let owner = cx.weak_entity();
        let mut app = cx.to_async();
        let service = self.service.clone();
        let key = id.clone();
        download.operation.load_then(
            cx,
            move |this| &mut this.downloads.entry(key).or_default().operation,
            async move {
                let mut stream = service
                    .download_speech_model(agent::DownloadSpeechModelRequest { id: id.clone() })
                    .await?;
                while let Some(frame) = stream.next().await? {
                    if frame.done {
                        return Ok(());
                    }
                    if frame.total_bytes <= 0 {
                        continue;
                    }
                    let percent = (frame.downloaded_bytes.clamp(0, frame.total_bytes) as f64 * 100.
                        / frame.total_bytes as f64) as u8;
                    let _ = owner.update(&mut app, |this, cx| {
                        if let Some(item) = this.downloads.get_mut(&id)
                            && item.percent != percent
                        {
                            item.percent = percent;
                            cx.notify();
                        }
                    });
                }
                Err(tt("connection.error.closed").into())
            },
            Self::catalog,
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_actions::{Command, StreamQuery};

    #[gpui::test]
    fn concurrent_downloads_are_keyed_and_stop_observing_when_closed(
        cx: &mut gpui::TestAppContext,
    ) {
        let (sender, receiver) = async_channel::bounded(4);
        let pane = cx.new(|cx| {
            let mut pane = Speech::new(Service::new(sender), Kind::Stt);
            for id in ["a", "b", "a"] {
                pane.start(id.into(), cx);
            }
            pane
        });
        cx.run_until_parked();
        let mut calls = Vec::new();
        while let Ok(Command::Stream(StreamQuery::DownloadSpeechModel(call))) = receiver.try_recv()
        {
            let downloaded = if call.request.id == "a" { 5 } else { 24 };
            call.reply
                .try_send(Ok(Some(agent::DownloadSpeechModelResponse {
                    downloaded_bytes: downloaded,
                    total_bytes: 20,
                    ..Default::default()
                })))
                .unwrap();
            calls.push(call);
        }
        assert_eq!(calls.len(), 2);
        cx.run_until_parked();
        pane.read_with(cx, |pane, _| {
            assert_eq!(pane.downloads["a"].percent, 25);
            assert_eq!(pane.downloads["b"].percent, 100);
        });
        drop(pane);
        cx.update(|_| {});
        cx.run_until_parked();
        assert!(calls.iter().all(|call| call.reply.is_closed()));
    }
}
