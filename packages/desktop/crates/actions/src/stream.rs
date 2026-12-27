//! Bounded ordered feature streams. Dropping the last reader stops the HTTP request.

use crate::{Call, Command, Service};
use async_channel::Receiver;
use harness_locales::tt;
use harness_wire::harness::{agent, cloud};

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
    ($($package:ident::$service:ident { $($method:ident $path:ident $variant:ident $request:ident $response:ident;)* })*) => {
        /// A generated request together with the output channel for its complete lifetime.
        pub enum StreamQuery {
            $($(
                #[doc = concat!("Open ", stringify!($variant), " on the active connection.")]
                $variant(Box<Call<$package::v1::$request, Option<$package::v1::$response>>>),
            )*)*
        }
        impl Service {
            $($(
                #[doc = concat!("Queue ", stringify!($variant), ". The first read reports connection errors.")]
                pub async fn $method(&self, request: $package::v1::$request) -> Result<Stream<$package::v1::$response>, String> {
                    let receiver = self.submit(request, STREAM_CAPACITY, |call| Command::Stream(StreamQuery::$variant(call))).await?;
                    Ok(Stream { receiver: Some(receiver) })
                }
            )*)*
        }
    };
}

/// Streaming operations shared by the feature interface and the runtime dispatcher.
#[macro_export]
macro_rules! feature_streams {
    ($define:ident) => {
        $define! {
            agent::ssh_host_service {
                connect_ssh_host CONNECT_SSH_HOST ConnectSshHost ConnectSshHostRequest ConnectSshHostResponse;
                connect_cloud_instance CONNECT_CLOUD_INSTANCE ConnectCloudInstance ConnectCloudInstanceRequest ConnectCloudInstanceResponse;
            }
            cloud::cloud_service {
                watch_instances WATCH_INSTANCES WatchInstances WatchInstancesRequest WatchInstancesResponse;
            }
            agent::agent_service {
                run_import_source RUN_IMPORT_SOURCE RunImportSource RunImportSourceRequest RunImportSourceResponse;
                run_claude_import RUN_CLAUDE_IMPORT RunClaudeImport RunClaudeImportRequest RunClaudeImportResponse;
                watch_attempt_group WATCH_ATTEMPT_GROUP WatchAttemptGroup WatchAttemptGroupRequest WatchAttemptGroupResponse;
                update_acp_agent UPDATE_ACP_AGENT UpdateAcpAgent UpdateAcpAgentRequest UpdateAcpAgentResponse;
                install_acp_agent INSTALL_ACP_AGENT InstallAcpAgent InstallAcpAgentRequest InstallAcpAgentResponse;
                connect_subscription CONNECT_SUBSCRIPTION ConnectSubscription ConnectSubscriptionRequest ConnectSubscriptionResponse;
                connect_chat_gpt CONNECT_CHAT_GPT ConnectChatGpt ConnectChatGptRequest ConnectChatGptResponse;
                watch_simulator WATCH_SIMULATOR WatchSimulator WatchSimulatorRequest WatchSimulatorResponse;
                install_browser INSTALL_BROWSER InstallBrowser InstallBrowserRequest InstallBrowserResponse;
                synthesize_speech SYNTHESIZE_SPEECH SynthesizeSpeech SynthesizeSpeechRequest SynthesizeSpeechResponse;
                download_speech_model DOWNLOAD_SPEECH_MODEL DownloadSpeechModel DownloadSpeechModelRequest DownloadSpeechModelResponse;
                watch_inbox WATCH_INBOX WatchInbox WatchInboxRequest WatchInboxResponse;
                ask_side_chat ASK_SIDE_CHAT AskSideChat AskSideChatRequest AskSideChatResponse;
                pull_ollama_model PULL_OLLAMA_MODEL PullOllamaModel PullOllamaModelRequest PullOllamaModelResponse;
            }
        }
    };
}

feature_streams!(streams);
