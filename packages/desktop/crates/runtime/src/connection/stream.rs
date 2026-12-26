use super::{Connection, query::QUERY_LIMIT};
use crate::describe;
use harness_actions::{Call, StreamQuery};
use harness_locales::tt;
use harness_transport::{Client, Error};
use harness_wire::{harness::agent::v1::agent_service, prost::Message};
use std::time::Instant;
use tokio::task::JoinSet;

impl Connection {
    pub(super) fn stream(&self, query: StreamQuery, connected: Instant, queries: &mut JoinSet<()>) {
        let allowed = queries.len() < QUERY_LIMIT
            && match &query {
                StreamQuery::AskSideChat(call) => {
                    self.selected(&call.request.session_id) && !call.request.side_chat_id.is_empty()
                }
                StreamQuery::WatchSimulator(call) => !call.request.udid.is_empty(),
                StreamQuery::InstallBrowser(_)
                | StreamQuery::SynthesizeSpeech(_)
                | StreamQuery::DownloadSpeechModel(_)
                | StreamQuery::WatchInbox(_)
                | StreamQuery::ConnectChatGpt(_)
                | StreamQuery::ConnectSubscription(_)
                | StreamQuery::InstallAcpAgent(_)
                | StreamQuery::UpdateAcpAgent(_)
                | StreamQuery::WatchAttemptGroup(_)
                | StreamQuery::RunClaudeImport(_)
                | StreamQuery::RunImportSource(_)
                | StreamQuery::PullOllamaModel(_) => true,
            };
        macro_rules! start {
            ($call:ident, $path:ident) => {
                if $call.submitted < connected || !allowed {
                    let _ = $call
                        .reply
                        .try_send(Err(tt("common.error.staleAction").into()));
                } else {
                    queries.spawn(read(self.client.clone(), agent_service::$path, *$call));
                }
            };
        }
        match query {
            StreamQuery::SynthesizeSpeech(call) => start!(call, SYNTHESIZE_SPEECH),
            StreamQuery::InstallBrowser(call) => start!(call, INSTALL_BROWSER),
            StreamQuery::WatchSimulator(call) => start!(call, WATCH_SIMULATOR),
            StreamQuery::ConnectChatGpt(call) => start!(call, CONNECT_CHAT_GPT),
            StreamQuery::ConnectSubscription(call) => start!(call, CONNECT_SUBSCRIPTION),
            StreamQuery::InstallAcpAgent(call) => start!(call, INSTALL_ACP_AGENT),
            StreamQuery::UpdateAcpAgent(call) => start!(call, UPDATE_ACP_AGENT),
            StreamQuery::WatchAttemptGroup(call) => start!(call, WATCH_ATTEMPT_GROUP),
            StreamQuery::RunClaudeImport(call) => start!(call, RUN_CLAUDE_IMPORT),
            StreamQuery::RunImportSource(call) => start!(call, RUN_IMPORT_SOURCE),
            StreamQuery::AskSideChat(call) => start!(call, ASK_SIDE_CHAT),
            StreamQuery::DownloadSpeechModel(call) => start!(call, DOWNLOAD_SPEECH_MODEL),
            StreamQuery::WatchInbox(call) => start!(call, WATCH_INBOX),
            StreamQuery::PullOllamaModel(call) => start!(call, PULL_OLLAMA_MODEL),
        }
    }
}

async fn read<I: Message, O: Message + Default>(
    client: Client,
    path: &'static str,
    call: Call<I, Option<O>>,
) {
    let pump = async {
        let mut reader = client
            .stream(path, &call.request, path == agent_service::WATCH_INBOX)
            .await?;
        while let Some(event) = reader.next().await? {
            if call.reply.send(Ok(Some(event))).await.is_err() {
                break;
            }
        }
        Ok::<_, Error>(None)
    };
    tokio::select! {
        biased;
        _ = call.reply.closed() => {}
        result = pump => {
            let _ = call.reply.send(result.map_err(|error| describe(error).to_owned())).await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_actions::{Command, Service};

    #[tokio::test]
    async fn explicit_end_disconnect_and_reader_drop_are_distinct() {
        let (sender, commands) = async_channel::bounded(1);
        let service = Service::new(sender);
        let open = || async {
            let stream = service.watch_inbox(Default::default()).await.unwrap();
            let Command::Stream(StreamQuery::WatchInbox(call)) = commands.recv().await.unwrap()
            else {
                panic!("expected WatchInbox");
            };
            (stream, call.reply)
        };
        let (mut stream, reply) = open().await;
        reply.try_send(Ok(None)).unwrap();
        assert_eq!(stream.next().await, Ok(None));
        assert!(reply.is_closed());

        let (mut stream, reply) = open().await;
        drop(reply);
        assert!(stream.next().await.is_err());
        assert_eq!(stream.next().await, Ok(None));

        let (stream, reply) = open().await;
        drop(stream);
        assert!(reply.is_closed());
    }
}
