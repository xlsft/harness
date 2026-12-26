//! Bounded ordered feature streams. Dropping the last reader stops the HTTP request.

use crate::{Call, Command, Service};
use async_channel::Receiver;
use harness_locales::tt;
use harness_wire::harness::agent::v1::*;

const STREAM_CAPACITY: usize = 8;

/// One ordered sequence of generated messages from the connected agent.
pub struct Stream<T> {
    receiver: Option<Receiver<Result<Option<T>, String>>>,
}

impl<T> Stream<T> {
    /// Receive the next message. A clean end returns None, a disconnect reports an error.
    pub async fn next(&mut self) -> Result<Option<T>, String> {
        let Some(receiver) = self.receiver.as_ref() else {
            return Ok(None);
        };
        let result = receiver
            .recv()
            .await
            .unwrap_or_else(|_| Err(tt("connection.error.closed").into()));
        if !matches!(result, Ok(Some(_))) {
            self.receiver = None;
        }
        result
    }
}

macro_rules! streams {
    ($($method:ident $variant:ident $request:ident $response:ident;)*) => {
        /// A generated request together with the output channel for its complete lifetime.
        pub enum StreamQuery {
            $(
                #[doc = concat!("Open ", stringify!($variant), " on the active connection.")]
                $variant(Box<Call<$request, Option<$response>>>),
            )*
        }
        impl Service {
            $(
                #[doc = concat!("Queue ", stringify!($variant), ". The first read reports connection errors.")]
                pub async fn $method(&self, request: $request) -> Result<Stream<$response>, String> {
                    let receiver = self.submit(request, STREAM_CAPACITY, |call| Command::Stream(StreamQuery::$variant(call))).await?;
                    Ok(Stream { receiver: Some(receiver) })
                }
            )*
        }
    };
}

streams! {
    run_import_source RunImportSource RunImportSourceRequest RunImportSourceResponse;
    run_claude_import RunClaudeImport RunClaudeImportRequest RunClaudeImportResponse;
    watch_attempt_group WatchAttemptGroup WatchAttemptGroupRequest WatchAttemptGroupResponse;
    update_acp_agent UpdateAcpAgent UpdateAcpAgentRequest UpdateAcpAgentResponse;
    install_acp_agent InstallAcpAgent InstallAcpAgentRequest InstallAcpAgentResponse;
    connect_subscription ConnectSubscription ConnectSubscriptionRequest ConnectSubscriptionResponse;
    connect_chat_gpt ConnectChatGpt ConnectChatGptRequest ConnectChatGptResponse;
    watch_simulator WatchSimulator WatchSimulatorRequest WatchSimulatorResponse;
    install_browser InstallBrowser InstallBrowserRequest InstallBrowserResponse;
    synthesize_speech SynthesizeSpeech SynthesizeSpeechRequest SynthesizeSpeechResponse;
    download_speech_model DownloadSpeechModel DownloadSpeechModelRequest DownloadSpeechModelResponse;
    watch_inbox WatchInbox WatchInboxRequest WatchInboxResponse;
    ask_side_chat AskSideChat AskSideChatRequest AskSideChatResponse;
    pull_ollama_model PullOllamaModel PullOllamaModelRequest PullOllamaModelResponse;
}
