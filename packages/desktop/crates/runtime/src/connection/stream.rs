use super::{Connection, query::QUERY_LIMIT};
use crate::describe;
use harness_actions::{Call, StreamQuery};
use harness_locales::tt;
use harness_transport::{Client, Error};
use harness_wire::{
    harness::{agent, cloud},
    prost::Message,
};
use std::time::Instant;
use tokio::task::JoinSet;

macro_rules! destination {
    ($connection:ident, ssh_host_service) => {
        $connection.local.clone()
    };
    ($connection:ident, cloud_service) => {
        $connection.local.clone()
    };
    ($connection:ident, agent_service) => {
        $connection.client.clone()
    };
}

macro_rules! filter {
    (ssh_host_service, $response:ty) => {
        |event: &mut $response| {
            if let Some(connection) = &mut event.connection {
                crate::connection::query::redact(connection);
            }
        }
    };
    ($service:ident, $response:ty) => {
        |_: &mut $response| {}
    };
}

macro_rules! define_streams {
    ($($package:ident::$service:ident { $($method:ident $path:ident $variant:ident $request:ident $response:ident;)* })*) => {
        impl Connection {
            pub(super) fn stream(&self, query: StreamQuery, connected: Instant, queries: &mut JoinSet<()>) {
                let allowed = queries.len() < QUERY_LIMIT && self.permits_stream(&query);
                match query {
                    $($(
                        StreamQuery::$variant(call) => {
                            if call.submitted < connected || !allowed {
                                let _ = call.reply.try_send(Err(tt("common.error.staleAction").into()));
                                return;
                            }
                            queries.spawn(read(destination!(self, $service), $package::v1::$service::$path, *call, filter!($service, $package::v1::$response)));
                        }
                    )*)*
                }
            }
        }
    };
}

harness_actions::feature_streams!(define_streams);

impl Connection {
    fn permits_stream(&self, query: &StreamQuery) -> bool {
        match query {
            StreamQuery::ConnectSshHost(call) => {
                !call.request.id.is_empty() && call.request.origin.is_empty()
            }
            StreamQuery::ConnectCloudInstance(call) => {
                !call.request.instance_id.is_empty() && call.request.origin.is_empty()
            }
            StreamQuery::AskSideChat(call) => {
                self.selected(&call.request.session_id) && !call.request.side_chat_id.is_empty()
            }
            StreamQuery::WatchSimulator(call) => !call.request.udid.is_empty(),
            StreamQuery::WatchAttemptGroup(call) => !call.request.id.is_empty(),
            _ => true,
        }
    }
}

async fn read<I: Message, O: Message + Default>(
    client: Client,
    path: &'static str,
    call: Call<I, Option<O>>,
    filter: fn(&mut O),
) {
    let pump = async {
        let mut reader = client
            .stream(
                path,
                &call.request,
                path == agent::v1::agent_service::WATCH_INBOX,
            )
            .await?;
        while let Some(mut event) = reader.next().await? {
            filter(&mut event);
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

    #[test]
    fn connection_progress_hides_both_ssh_and_cloud_tunnels() {
        let connection = agent::v1::SshConnection {
            url: "http://127.0.0.1:12345".into(),
            token: "unused".into(),
            ..Default::default()
        };
        let mut ssh = agent::v1::ConnectSshHostResponse {
            connection: Some(connection.clone()),
            ..Default::default()
        };
        let mut cloud = agent::v1::ConnectCloudInstanceResponse {
            connection: Some(connection),
            ..Default::default()
        };
        (filter!(ssh_host_service, agent::v1::ConnectSshHostResponse))(&mut ssh);
        (filter!(ssh_host_service, agent::v1::ConnectCloudInstanceResponse))(&mut cloud);
        for connection in [ssh.connection.unwrap(), cloud.connection.unwrap()] {
            assert!(connection.url.is_empty() && connection.token.is_empty());
        }
    }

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
