mod metadata;
mod query;
mod socket;
mod stream;

use crate::{
    describe,
    reader::{Shared, follow},
};
use async_channel::{Receiver, Sender};
use harness_actions::{Command, Update};
use harness_locales::tt;
use harness_session::{Catalog, Session};
use harness_transport::{Client, Error};
use harness_wire::harness::agent::v1::*;
use harness_workspace::Registry;
use std::sync::{Arc, RwLock};
use tokio::task::JoinSet;

pub(super) struct Connection {
    pub(super) local: Client,
    client: Client,
    registry: Arc<Registry>,
    catalog: Catalog,
    active: Option<Shared>,
    readers: JoinSet<Result<(), Error>>,
}

impl Connection {
    pub(super) fn new(client: Client, registry: Arc<Registry>) -> Self {
        Self {
            local: client.clone(),
            client,
            registry,
            catalog: Catalog::default(),
            active: None,
            readers: JoinSet::new(),
        }
    }

    pub(super) fn with_host(mut self, remote: Client) -> Self {
        self.client = remote;
        self
    }

    pub(super) async fn serve(
        mut self,
        commands: &Receiver<Command>,
        updates: &Sender<Update>,
    ) -> Result<Option<Command>, Error> {
        let mut queries = JoinSet::<()>::new();
        let mut sockets = JoinSet::<()>::new();
        let profile = self
            .client
            .initialize(InitializeRequest {
                frontend: "desktop".into(),
                frontend_version: crate::DESKTOP_VERSION.into(),
            })
            .await?;
        let (sessions, folders) = tokio::join!(
            self.client.list_sessions(ListSessionsRequest::default()),
            self.client
                .list_recent_folders(ListRecentFoldersRequest::default())
        );
        self.catalog = Catalog::new(sessions?.sessions);
        let folders = folders?.folders;
        // No interaction can target this connection until its profile is published.
        // Never deliver queued mutations, even for a matching session ID, to a new host.
        let connected = std::time::Instant::now();
        if let Some(command) = pending_control(commands) {
            return Ok(Some(command));
        }
        if updates
            .send(Update::Profile(Box::new(profile)))
            .await
            .is_err()
            || updates.send(Update::Folders(folders)).await.is_err()
        {
            return Ok(None);
        }

        if updates
            .send(Update::Connected(self.catalog.clone()))
            .await
            .is_err()
        {
            return Ok(None);
        }
        let (redraw, pending) = async_channel::bounded::<Shared>(1);
        loop {
            let command = tokio::select! {
                changed = pending.recv() => {
                    self.redraw(changed.map_err(|_| Error::Connection)?, updates).await?;
                    continue;
                }
                result = sockets.join_next(), if !sockets.is_empty() => {
                    if let Some(result) = result { result.map_err(|_| Error::Connection)?; }
                    continue;
                }
                result = queries.join_next(), if !queries.is_empty() => {
                    if let Some(result) = result { result.map_err(|_| Error::Connection)?; }
                    continue;
                }
                result = self.readers.join_next(), if !self.readers.is_empty() => {
                    if let Some(result) = result { result.map_err(|_| Error::Connection)??; }
                    continue;
                }
                command = commands.recv() => match command {
                    Ok(command) => command,
                    Err(_) => return Ok(None),
                }
            };
            let response = match command {
                Command::Socket(call) => {
                    if call.submitted >= connected {
                        sockets.spawn(socket::connect(self.client.clone(), *call));
                    }
                    continue;
                }
                Command::Stream(query) => {
                    self.stream(query, connected, &mut queries);
                    continue;
                }
                Command::Query(query) => {
                    self.dispatch(query, connected, &mut queries);
                    continue;
                }
                Command::Deselect => {
                    self.readers.shutdown().await;
                    self.observe(updates).await?;
                    self.active = None;
                    continue;
                }
                Command::Logout | Command::Retry | Command::SwitchHost(_) => {
                    self.readers.shutdown().await;
                    queries.shutdown().await;
                    sockets.shutdown().await;
                    return Ok(Some(command));
                }
                Command::Open(id) => {
                    self.open(Some(id), CreateSessionRequest::default(), updates, &redraw)
                        .await
                }
                Command::Create(request) => self.open(None, *request, updates, &redraw).await,
                Command::UpdateSession(request) => self.update_session(request, updates).await,
                Command::DeleteSession(request) => self.delete_session(request, updates).await,
                command => self.apply(command).await,
            };
            let update = response.unwrap_or_else(|error| Update::Error(describe(error).into()));
            if updates.send(update).await.is_err() {
                return Ok(None);
            }
        }
    }

    async fn redraw(&mut self, session: Shared, updates: &Sender<Update>) -> Result<(), Error> {
        // A queued redraw can outlive a reader even when the same session ID is reopened.
        if !self
            .active
            .as_ref()
            .is_some_and(|active| Arc::ptr_eq(active, &session))
        {
            return Ok(());
        }
        self.observe(updates).await?;
        updates
            .send(Update::Session(session))
            .await
            .map_err(|_| Error::Connection)
    }

    async fn observe(&mut self, updates: &Sender<Update>) -> Result<(), Error> {
        let Some(active) = &self.active else {
            return Ok(());
        };
        let changed = {
            let data = active.read().map_err(|_| Error::Protocol)?;
            self.catalog.observe(&data)
        };
        if changed {
            self.publish(updates).await?;
        }
        Ok(())
    }

    async fn publish(&self, updates: &Sender<Update>) -> Result<(), Error> {
        updates
            .send(Update::Catalog(self.catalog.clone()))
            .await
            .map_err(|_| Error::Connection)
    }

    async fn open(
        &mut self,
        id: Option<String>,
        mut request: CreateSessionRequest,
        updates: &Sender<Update>,
        redraw: &Sender<Shared>,
    ) -> Result<Update, Error> {
        let existing = id.as_deref().and_then(|id| self.catalog.get(id));
        if id.is_some() && existing.is_none_or(|info| info.archived) {
            return Ok(Update::Error(tt("session.error.unavailable").into()));
        }
        let (selected, created) = if let Some(remote) = existing.filter(|info| info.remote) {
            (remote.id.clone(), None)
        } else {
            if let Some(info) = existing {
                request.cwd.clone_from(&info.cwd);
                request.resume_session_id.clone_from(&info.id);
            }
            let info = self
                .client
                .create_session(request)
                .await?
                .session
                .ok_or(Error::Protocol)?;
            (info.id.clone(), Some(info))
        };
        self.readers.shutdown().await;
        self.observe(updates).await?;
        updates
            .send(Update::Opening(selected.clone()))
            .await
            .map_err(|_| Error::Connection)?;
        if created.is_some_and(|info| self.catalog.upsert(&info)) {
            self.publish(updates).await?;
        }
        let session = Arc::new(RwLock::new(Session::new(selected)));
        self.active = Some(session.clone());
        self.readers
            .spawn(follow(self.client.clone(), session.clone(), redraw.clone()));
        Ok(Update::Session(session))
    }

    fn eligible(&self, command: &Command) -> bool {
        let Some(active) = &self.active else {
            return false;
        };
        let Ok(session) = active.read() else {
            return false;
        };
        crate::eligibility::eligible(&session, command, &self.registry)
    }

    async fn apply(&self, command: Command) -> Result<Update, Error> {
        if !self.eligible(&command) {
            return Ok(Update::Error(tt("common.error.staleAction").into()));
        }
        match command {
            Command::Send(request) => {
                let session_id = request.session_id.clone();
                self.client.send_user_message(request).await?;
                return Ok(Update::Sent(session_id));
            }
            Command::SetModel(request) => {
                self.client.set_model(request).await?;
            }
            Command::SetEffort(request) => {
                self.client.set_effort(request).await?;
            }
            Command::SetPermissionMode(request) => {
                self.client.set_permission_mode(request).await?;
            }
            Command::SetAcpMode(request) => {
                self.client.set_acp_mode(request).await?;
            }
            Command::Interrupt(session_id) => {
                self.client
                    .interrupt(InterruptRequest { session_id })
                    .await?;
            }
            Command::Background {
                session_id,
                tool_use_id,
            } => {
                self.client
                    .background_tool_call(BackgroundToolCallRequest {
                        session_id,
                        tool_use_id,
                        reason: BackgroundReason::User.into(),
                    })
                    .await?;
            }
            Command::Permission(request) => {
                self.client.respond_to_permission(request).await?;
            }
            Command::Plan(request) => {
                self.client.respond_to_plan(request).await?;
            }
            Command::Question(request) => {
                self.client.answer_question(request).await?;
            }
            Command::Withdraw(request) => {
                if !self.client.remove_queued_message(request).await?.removed {
                    return Ok(Update::Error(tt("composer.error.alreadySent").into()));
                }
            }
            _ => unreachable!("only session mutations pass the eligibility check"),
        }
        Ok(Update::Resolved)
    }
}

fn pending_control(commands: &Receiver<Command>) -> Option<Command> {
    for _ in 0..commands.len() {
        let command = commands.try_recv().ok()?;
        if matches!(
            command,
            Command::Logout | Command::Retry | Command::SwitchHost(_)
        ) {
            return Some(command);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn startup_drops_queued_actions_but_keeps_host_selection() {
        let (sender, commands) = async_channel::bounded(3);
        sender.try_send(Command::Create(Box::default())).unwrap();
        sender.try_send(Command::SwitchHost(None)).unwrap();
        sender.try_send(Command::Open("same".into())).unwrap();
        assert!(matches!(
            pending_control(&commands),
            Some(Command::SwitchHost(None))
        ));
        assert!(pending_control(&commands).is_none());
        assert!(commands.is_empty());
    }

    #[tokio::test]
    async fn redraw_ignores_retired_readers_and_only_publishes_new_metadata() {
        let client = Client::new("http://127.0.0.1:12345", "unused").unwrap();
        let mut connection = Connection::new(client, Default::default());
        let (updates, receiver) = async_channel::bounded(4);
        let current = Arc::new(RwLock::new(Session::new("same")));
        connection.active = Some(current.clone());
        let retired = Arc::new(RwLock::new(Session::new("same")));
        connection.redraw(retired, &updates).await.unwrap();
        assert!(receiver.is_empty());

        current.write().unwrap().apply(SubscribeResponse {
            session: Some(SessionInfo {
                id: "same".into(),
                ..Default::default()
            }),
            ..Default::default()
        });
        connection.redraw(current.clone(), &updates).await.unwrap();
        let Update::Catalog(catalog) = receiver.try_recv().unwrap() else {
            panic!("expected updated catalog")
        };
        assert!(catalog.get("same").is_some());
        assert!(matches!(receiver.try_recv(), Ok(Update::Session(_))));
        connection.redraw(current, &updates).await.unwrap();
        assert!(matches!(receiver.try_recv(), Ok(Update::Session(_))));
        assert!(receiver.is_empty());
    }
}
