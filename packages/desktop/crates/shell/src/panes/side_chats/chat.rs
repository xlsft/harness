//! One entity per conversation. Switching tabs leaves other drafts and streams alone.
use gpui::{App, Context, Entity, ScrollHandle, Task};
use harness_input::TextInput;
use harness_locales::tt;
use harness_wire::harness::{
    agent::v1::{
        AskSideChatRequest, AskSideChatResponse, CreateSideChatRequest, GetSideChatRequest,
        GetSideChatResponse, SideChatInfo, SideChatMessage, StopSideChatRequest,
        StopSideChatResponse, UpdateSideChatRequest, ask_side_chat_response::Event,
    },
    llm::v1::Effort,
};

use super::{PaneContext, Resource};
use crate::controls::{fit_effort, parse_effort};

pub(super) struct Chat {
    pub ctx: PaneContext,
    pub info: Option<SideChatInfo>,
    pub messages: Vec<SideChatMessage>,
    pub history: Resource<GetSideChatResponse>,
    pub save: Resource<SideChatInfo>,
    pub stop: Resource<StopSideChatResponse>,
    pub stream: Option<Task<()>>,
    pub error: Option<String>,
    pub input: Option<Entity<TextInput>>,
    pub quote: String,
    pub focus_input: bool,
    pub scroll: ScrollHandle,
    pub partial: Option<String>,
    loaded: bool,
}

impl Chat {
    pub fn new(ctx: PaneContext, info: Option<SideChatInfo>, quote: String) -> Self {
        Self {
            ctx,
            loaded: info.is_none(),
            info,
            focus_input: !quote.is_empty(),
            quote,
            messages: Vec::new(),
            history: Resource::default(),
            save: Resource::default(),
            stream: None,
            stop: Resource::default(),
            error: None,
            partial: None,
            input: None,
            scroll: ScrollHandle::new(),
        }
    }

    pub fn saving(&self) -> bool {
        self.save.loading() || self.history.loading()
    }

    pub fn load(&mut self, cx: &mut Context<Self>) {
        let Some(info) = &self.info else { return };
        if self.loaded || self.saving() || self.stream.is_some() {
            return;
        }
        let service = self.ctx.service.clone();
        let request = GetSideChatRequest {
            session_id: self.ctx.session_id.clone(),
            side_chat_id: info.side_chat_id.clone(),
        };
        self.history.load_then(
            cx,
            |this| &mut this.history,
            async move { service.get_side_chat(request).await },
            |this, _| {
                let Some(response) = this.history.take() else {
                    return;
                };
                if let Some(info) = response.side_chat {
                    this.info = Some(info);
                }
                this.messages = response.messages;
                this.loaded = true;
                this.scroll.scroll_to_bottom();
            },
        );
    }

    pub fn settings(&self) -> (String, Effort) {
        if let Some(info) = &self.info {
            return (info.model.clone(), info.effort());
        }
        self.ctx
            .session
            .as_ref()
            .and_then(|session| {
                let session = session.read().ok()?;
                let info = session.info()?;
                Some((
                    info.model.clone(),
                    parse_effort(&info.effort).unwrap_or(Effort::Medium),
                ))
            })
            .unwrap_or_default()
    }

    pub fn change_model(&mut self, model: String, cx: &mut Context<Self>) {
        let effort = self.ctx.profile(cx).and_then(|p| {
            let choice = p.models.iter().find(|m| m.id == model)?;
            fit_effort(self.settings().1, choice)
        });
        self.save(Some(model), effort, false, cx);
    }

    pub fn change_effort(&mut self, effort: Effort, cx: &mut Context<Self>) {
        self.save(None, Some(effort), false, cx);
    }

    pub fn create(&mut self, ask: bool, cx: &mut Context<Self>) {
        self.save(None, None, ask, cx);
    }

    fn save(
        &mut self,
        model: Option<String>,
        effort: Option<Effort>,
        ask: bool,
        cx: &mut Context<Self>,
    ) {
        if self.saving() || self.stream.is_some() || !self.loaded {
            return;
        }
        let service = self.ctx.service.clone();
        let session_id = self.ctx.session_id.clone();
        let existing = self.info.as_ref().map(|info| info.side_chat_id.clone());
        let defaults = self.settings();
        self.save.load_then(
            cx,
            |this| &mut this.save,
            async move {
                let info = if let Some(side_chat_id) = existing {
                    service
                        .update_side_chat(UpdateSideChatRequest {
                            session_id,
                            side_chat_id,
                            model,
                            effort: effort.map(|e| e as i32),
                            title: None,
                        })
                        .await?
                        .side_chat
                } else {
                    service
                        .create_side_chat(CreateSideChatRequest {
                            session_id,
                            model: model.unwrap_or(defaults.0),
                            effort: effort.unwrap_or(defaults.1) as i32,
                            ..Default::default()
                        })
                        .await?
                        .side_chat
                };
                info.ok_or_else(|| tt("session.sideChat.loadError").to_owned())
            },
            move |this, cx| {
                this.info = this.save.take();
                if ask {
                    this.send(cx);
                }
            },
        );
    }

    pub fn text(&self, cx: &App) -> String {
        self.input
            .as_ref()
            .map(|input| input.read(cx).value().trim().to_owned())
            .unwrap_or_default()
    }

    pub fn send(&mut self, cx: &mut Context<Self>) {
        if self.saving() || !self.loaded || self.stream.is_some() {
            return;
        }
        let text = self.text(cx);
        if text.is_empty() {
            return;
        }
        let Some(info) = &self.info else {
            return self.create(true, cx);
        };
        let request = AskSideChatRequest {
            session_id: self.ctx.session_id.clone(),
            side_chat_id: info.side_chat_id.clone(),
            text,
            quote: self.quote.clone(),
            ..Default::default()
        };
        let service = self.ctx.service.clone();
        self.error = None;
        self.save.clear();
        self.stream = Some(cx.spawn(async move |owner, cx| {
            let result = async {
                let mut stream = service.ask_side_chat(request).await?;
                while let Some(frame) = stream.next().await? {
                    let finished = owner
                        .update(cx, |this, cx| {
                            let end = this.receive(frame);
                            this.scroll.scroll_to_bottom();
                            cx.notify();
                            end
                        })
                        .unwrap_or(true);
                    if finished {
                        return Ok(());
                    }
                }
                Err(tt("session.sideChat.streamInterrupted").to_owned())
            }
            .await;
            if let Err(error) = result {
                let _ = owner.update(cx, |this, cx| {
                    this.finish(Some(error));
                    cx.notify();
                });
            }
        }));
        cx.notify();
    }

    fn receive(&mut self, frame: AskSideChatResponse) -> bool {
        match frame.event {
            Some(Event::Question(question)) => {
                // Keep the input and quote until the server acknowledges storing them.
                self.messages.push(question);
                self.input = None;
                self.quote.clear();
                self.partial = Some(String::new());
            }
            Some(Event::Delta(text)) => {
                if let Some(partial) = &mut self.partial {
                    partial.push_str(&text);
                }
            }
            Some(Event::Answer(answer)) => {
                self.messages.push(answer);
                if let Some(info) = frame.side_chat {
                    self.info = Some(info);
                }
                self.partial = None;
                self.finish(None);
                return true;
            }
            None => {}
        }
        false
    }

    fn finish(&mut self, error: Option<String>) {
        if let Some(text) = self.partial.take().filter(|text| !text.is_empty()) {
            self.messages.push(SideChatMessage {
                role: "assistant".into(),
                text,
                stopped: true,
                ..Default::default()
            });
        }
        self.stream = None;
        self.stop.clear();
        self.error = error;
    }

    pub fn stop(&mut self, cx: &mut Context<Self>) {
        if self.stream.is_none() || self.stop.loading() || self.stop.data().is_some() {
            return;
        }
        let Some(info) = &self.info else { return };
        let service = self.ctx.service.clone();
        let request = StopSideChatRequest {
            session_id: self.ctx.session_id.clone(),
            side_chat_id: info.side_chat_id.clone(),
        };
        // Dropping the asking stream also cancels the answer if the stop RPC cannot reach it.
        self.stop.load_then(
            cx,
            |this| &mut this.stop,
            async move { Ok(service.stop_side_chat(request).await.unwrap_or_default()) },
            |this, _| {
                if !this.stop.data().is_some_and(|response| response.stopped) {
                    this.finish(None);
                }
            },
        );
    }
}

#[cfg(test)]
#[path = "test/fixtures/answer.rs"]
mod fixtures;

#[cfg(test)]
mod tests {
    use super::fixtures::*;

    #[test]
    fn interruption_before_ack_keeps_quote_and_no_user_message() {
        let mut tab = chat();
        tab.finish(Some("Disconnected".into()));
        assert_eq!(tab.quote, "the original quotation");
        assert!(tab.messages.is_empty());
        assert!(tab.error.is_some());
    }

    #[test]
    fn interrupted_answer_keeps_received_text_without_replaying_question() {
        let mut tab = chat();
        assert!(!tab.receive(question()));
        assert!(tab.quote.is_empty());
        assert!(!tab.receive(delta("Partial ")));
        assert!(!tab.receive(delta("answer")));
        tab.finish(None);
        assert_eq!(tab.messages.len(), 2);
        assert_eq!(tab.messages[1].text, "Partial answer");
        assert!(tab.messages[1].stopped);
        assert!(tab.partial.is_none());
    }

    #[test]
    fn final_answer_supersedes_deltas_and_renames_only_its_tab() {
        let mut tab = chat();
        let other = chat();
        tab.receive(question());
        tab.receive(delta("The unfinished"));
        assert!(tab.receive(answer()));
        assert_eq!(tab.messages.len(), 2);
        assert_eq!(tab.messages[1].text, "The finished answer.");
        assert_eq!(tab.info.unwrap().title, "What changed?");
        assert!(tab.partial.is_none());
        assert!(other.messages.is_empty());
        assert_eq!(other.info.unwrap().title, "Side chat");
    }

    #[gpui::test]
    fn side_chat_keeps_its_draft_before_ack_and_drops_the_finished_stream(
        cx: &mut gpui::TestAppContext,
    ) {
        use harness_actions::{Command, StreamQuery};
        let (tab, commands, cx) = queued(cx);
        cx.simulate_keystrokes("h i enter enter");
        let Command::Stream(StreamQuery::AskSideChat(first)) = commands.try_recv().unwrap() else {
            panic!("expected a side chat question");
        };
        assert_eq!(first.request.text, "hi");
        assert_eq!(first.request.quote, "the original quotation");
        assert_eq!(first.request.side_chat_id, "thread");
        assert_eq!(first.request.session_id, "session");
        assert!(commands.is_empty());
        first.reply.try_send(Err("Disconnected".into())).unwrap();
        cx.run_until_parked();
        tab.update(cx, |chat, cx| {
            assert_eq!(chat.text(cx), "hi");
            assert!(chat.error.is_some());
            chat.send(cx);
        });
        cx.run_until_parked();
        let Command::Stream(StreamQuery::AskSideChat(retry)) = commands.try_recv().unwrap() else {
            panic!("expected a side chat retry");
        };
        assert_eq!(retry.request, first.request);
        for frame in [question(), delta("The "), answer()] {
            retry.reply.try_send(Ok(Some(frame))).unwrap();
        }
        cx.run_until_parked();
        assert!(retry.reply.is_closed());
        tab.update(cx, |chat, cx| {
            assert_eq!(chat.messages.len(), 2);
            assert!(chat.text(cx).is_empty());
            assert!(chat.quote.is_empty());
            assert!(chat.stream.is_none());
        });
    }
}
