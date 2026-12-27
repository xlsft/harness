mod browser;

use super::Connection;
use crate::describe;
use harness_actions::{Call, Query};
use harness_locales::tt;
use harness_wire::harness::{agent, auth, library, llm, mcp, speech, sync, vcs};
use std::time::Instant;
use tokio::task::JoinSet;

// Bound in-flight sidecar requests even if consumers continually replenish the command queue.
pub(super) const QUERY_LIMIT: usize = 32;

/// Never send a tunnel endpoint or bearer to a pane, including connection snapshots.
pub(super) fn redact(connection: &mut agent::v1::SshConnection) {
    connection.url = String::new();
    connection.token = String::new();
}

macro_rules! route {
    ($connection:ident, ssh_host_service) => {
        $connection.local.clone()
    };
    ($connection:ident, $service:ident) => {
        $connection.client.clone()
    };
}

macro_rules! sanitize {
    (LIST_SSH_CONNECTIONS, $response:ident) => {{
        let mut snapshot: agent::v1::ListSshConnectionsResponse = $response;
        snapshot.connections.iter_mut().for_each(redact);
        snapshot
    }};
    ($path:ident, $response:ident) => {
        $response
    };
}

macro_rules! define_dispatch {
    ($($package:ident::$service:ident { $($method:ident $path:ident $variant:ident $request:ident $response:ident;)* })*) => {
        impl Connection {
            pub(super) fn dispatch(&self, query: Query, connected: Instant, queries: &mut JoinSet<()>) {
                let allowed = queries.len() < QUERY_LIMIT && self.permits(&query);
                let client = self.client.clone();
                match query {
                    Query::ResumeBrowserSession(call) => {
                        let active = self.active.clone();
                        enqueue(queries, connected, allowed, *call, move |id| async move {
                            browser::resume(&client, active.as_ref(), &id).await
                        });
                    }
                    Query::OpenSessionBrowser(call) => enqueue(queries, connected, allowed, *call, move |request| async move {
                        browser::browser_ticket(client.unary(agent::v1::agent_service::OPEN_BROWSER, request).await)
                    }),
                    Query::ArtifactContent(call) => enqueue(queries, connected, allowed, *call, move |request| async move {
                        client.artifact_content(request).await
                    }),
                    Query::ArtifactThumbnail(call) => enqueue(queries, connected, allowed, *call, move |request| async move {
                        client.artifact_thumbnail(request).await
                    }),
                    $($(
                        Query::$variant(call) => {
                            let destination = route!(self, $service);
                            enqueue(queries, connected, allowed, *call, move |request| async move {
                                let response = destination.unary::<$package::v1::$response>($package::v1::$service::$path, request).await?;
                                Ok(sanitize!($path, response))
                            });
                        }
                    )*)*
                }
            }
        }
    };
}

harness_actions::feature_queries!(define_dispatch);

impl Connection {
    pub(super) fn selected(&self, id: &str) -> bool {
        self.active.as_ref().is_some_and(|active| {
            active
                .read()
                .is_ok_and(|session| session.id() == id && session.writable())
        })
    }

    fn permits(&self, query: &Query) -> bool {
        match query {
            Query::RecordBrowser(call) => self.selected(&call.request.session_id),
            Query::BootSimulator(call) => !call.request.udid.is_empty(),
            Query::ShutdownSimulator(call) => !call.request.udid.is_empty(),
            Query::SimulatorInput(call) => {
                !call.request.udid.is_empty() && call.request.input.is_some()
            }
            Query::SendUserMessage(call) => self.active.as_ref().is_some_and(|active| {
                active
                    .read()
                    .is_ok_and(|session| crate::eligibility::can_send(&session, &call.request))
            }),
            Query::RunShellCommand(call) => {
                self.selected(&call.request.session_id) && !call.request.command.trim().is_empty()
            }
            Query::StopShellCommand(call) => {
                self.selected(&call.request.session_id) && !call.request.command_id.is_empty()
            }
            Query::KeepAttempt(call) => {
                !call.request.group_id.is_empty() && call.request.index >= 0
            }
            Query::DiscardAttempts(call) => !call.request.group_id.is_empty(),
            Query::SetOutputStyle(call) => self.selected(&call.request.session_id),
            Query::PutDocument(call) => call.request.base_version.is_some(),
            Query::DeleteDocument(call) => {
                !call.request.id.is_empty() && call.request.base_version.is_some_and(|v| v > 0)
            }
            Query::RevokeBrowserSite(call) => !call.request.site.trim().is_empty(),
            Query::SetKeepAwake(call) => self.selected(&call.request.session_id),
            Query::StopTask(call) => {
                self.selected(&call.request.session_id) && !call.request.task_id.is_empty()
            }
            Query::StopSubagent(call) => {
                self.selected(&call.request.session_id) && !call.request.agent_id.is_empty()
            }
            Query::StopWorkflow(call) => {
                self.selected(&call.request.session_id) && !call.request.workflow_id.is_empty()
            }
            Query::Rewind(call) => {
                self.selected(&call.request.session_id) && !call.request.checkpoint_id.is_empty()
            }
            Query::Compact(call) => self.selected(&call.request.session_id),
            Query::CreateSideChat(call) => self.selected(&call.request.session_id),
            Query::UpdateSideChat(call) => self.selected(&call.request.session_id),
            Query::DeleteSideChat(call) => self.selected(&call.request.session_id),
            Query::StopSideChat(call) => self.selected(&call.request.session_id),
            Query::CreateTerminal(call) => {
                call.request.session_id.is_empty() || self.selected(&call.request.session_id)
            }
            Query::OpenSessionBrowser(call) => {
                call.request.url.is_empty()
                    && browser::eligible(self.active.as_ref(), &call.request.session_id)
            }
            Query::ResumeBrowserSession(call) => {
                browser::eligible(self.active.as_ref(), &call.request)
            }
            Query::OpenBrowser(call) => self.selected(&call.request.session_id),
            Query::CloseBrowser(call) => self.selected(&call.request.session_id),
            Query::ClearBrowserData(call) => self.selected(&call.request.session_id),
            Query::StopPreviewServer(call) => self.selected(&call.request.session_id),
            Query::Interrupt(call) => self.catalog.get(&call.request.session_id).is_some(),
            Query::RespondToPermission(call) => {
                !call.request.request_id.is_empty()
                    && self.catalog.get(&call.request.session_id).is_some()
            }
            Query::AnswerQuestion(call) => {
                !call.request.request_id.is_empty()
                    && self.catalog.get(&call.request.session_id).is_some()
            }
            Query::RespondToPlan(call) => {
                !call.request.request_id.is_empty()
                    && self.catalog.get(&call.request.session_id).is_some()
            }
            _ => true,
        }
    }
}

fn enqueue<I, O: Send + 'static, F>(
    queries: &mut JoinSet<()>,
    connected: Instant,
    allowed: bool,
    call: Call<I, O>,
    operation: impl FnOnce(I) -> F,
) where
    F: Future<Output = Result<O, harness_transport::Error>> + Send + 'static,
{
    if call.submitted < connected || !allowed {
        let _ = call
            .reply
            .try_send(Err(tt("common.error.staleAction").into()));
        return;
    }
    let request = operation(call.request);
    queries.spawn(async move {
        tokio::select! {
            biased;
            _ = call.reply.closed() => {}
            result = request => {
                let _ = call.reply.try_send(result.map_err(|error| describe(error).to_owned()));
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_actions::{Command, Service};
    use harness_transport::Client;
    use harness_wire::harness::agent::v1::{ListTasksRequest, RewindRequest};

    #[test]
    fn tunnel_snapshots_preserve_identity_but_hide_the_endpoint_and_token() {
        let snapshot = agent::v1::ListSshConnectionsResponse {
            connections: vec![agent::v1::SshConnection {
                host_id: "dev".into(),
                url: "http://127.0.0.1:1234".into(),
                token: "unused".into(),
                ..Default::default()
            }],
        };
        let result = sanitize!(LIST_SSH_CONNECTIONS, snapshot);
        assert_eq!(result.connections[0].host_id, "dev");
        assert!(result.connections[0].token.is_empty());
        assert!(result.connections[0].url.is_empty());
    }

    #[tokio::test]
    async fn a_stale_browser_call_does_not_signal_a_closed_session() {
        let (sender, commands) = async_channel::bounded(1);
        let service = Service::new(sender);
        let mut queries = JoinSet::new();
        let connected = Instant::now();
        let operation = service.open_session_browser(agent::v1::OpenBrowserRequest {
            session_id: "stale".into(),
            ..Default::default()
        });
        let worker = async {
            let Command::Query(query @ Query::OpenSessionBrowser(_)) =
                commands.recv().await.unwrap()
            else {
                panic!("expected an initial browser dial")
            };
            connection().dispatch(query, connected, &mut queries);
        };
        let (reply, ()) = tokio::join!(operation, worker);
        assert!(reply.is_err());
        let resume = service.resume_browser_session("stale".into());
        let worker = async {
            let Command::Query(query @ Query::ResumeBrowserSession(_)) =
                commands.recv().await.unwrap()
            else {
                panic!("expected a scoped session resume")
            };
            connection().dispatch(query, connected, &mut queries);
        };
        let (reply, ()) = tokio::join!(resume, worker);
        assert!(reply.is_err());
        assert!(queries.is_empty());
    }

    fn connection() -> Connection {
        Connection::new(
            Client::new("http://127.0.0.1:12345", "unused").unwrap(),
            Default::default(),
        )
    }

    #[tokio::test]
    async fn a_dropped_caller_releases_only_its_own_reply_channel() {
        let (sender, commands) = async_channel::bounded(1);
        let service = Service::new(sender);
        let request = tokio::spawn(async move {
            service
                .list_tasks(ListTasksRequest {
                    session_id: "chosen".into(),
                })
                .await
        });
        let Command::Query(Query::ListTasks(call)) = commands.recv().await.unwrap() else {
            panic!("expected ListTasks")
        };
        assert_eq!(call.request.session_id, "chosen");
        request.abort();
        assert!(request.await.unwrap_err().is_cancelled());
        assert!(call.reply.is_closed());
    }

    #[tokio::test]
    async fn artifact_reads_cancel_before_ticket_acquisition_when_the_pane_closes() {
        let (reply, receiver) = async_channel::bounded::<Result<Vec<u8>, String>>(1);
        let connected = Instant::now();
        let call = Call {
            request: library::v1::GetArtifactRequest {
                id: "art_a".into(),
                version: 2,
            },
            reply,
            submitted: Instant::now(),
        };
        let mut queries = JoinSet::new();
        drop(receiver);
        enqueue(&mut queries, connected, true, call, |_| async {
            panic!("a closed pane may not request an artifact ticket")
        });
        assert!(matches!(queries.join_next().await, Some(Ok(()))));
    }

    #[tokio::test]
    async fn queued_requests_cannot_cross_connections_or_rewind_an_inactive_session() {
        let (sender, commands) = async_channel::bounded(1);
        let service = Service::new(sender);
        let mut queries = JoinSet::new();
        let reader = service.list_tasks(ListTasksRequest::default());
        let worker = async {
            let Command::Query(query) = commands.recv().await.unwrap() else {
                unreachable!()
            };
            connection().dispatch(
                query,
                Instant::now() + std::time::Duration::from_secs(1),
                &mut queries,
            );
        };
        let (result, ()) = tokio::join!(reader, worker);
        assert!(result.is_err());
        assert!(queries.is_empty());

        let connected = Instant::now();
        let action = service.rewind(RewindRequest {
            session_id: "inactive".into(),
            checkpoint_id: "checkpoint".into(),
            ..Default::default()
        });
        let worker = async {
            let Command::Query(query) = commands.recv().await.unwrap() else {
                unreachable!()
            };
            connection().dispatch(query, connected, &mut queries);
        };
        let (result, ()) = tokio::join!(action, worker);
        assert!(result.is_err());
        assert!(queries.is_empty());
    }
}
