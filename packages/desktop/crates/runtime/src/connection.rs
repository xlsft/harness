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
use std::sync::{Arc, RwLock, Weak};
use tokio::task::JoinSet;

pub(super) struct Connection {
    pub(super) local: Client,
    client: Client,
    registry: Arc<Registry>,
    catalog: Catalog,
    active: Option<Shared>,
    last_redraw: Weak<RwLock<Session>>,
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
            last_redraw: Weak::new(),
            readers: JoinSet::new(),
        }
    }

    pub(super) fn with_host(mut self, remote: Client) -> Self {
        self.client = remote;
        self
    }

    pub(super) async fn serve(
        mut self,
        auth: &harness_auth::Auth,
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
            // Validate a live switch before tearing down subscriptions or changing credentials.
            // Earlier queued commands were discarded during initialization.
            let command = match command {
                Command::SwitchAccount(target) => {
                    match crate::login::prepare_switch(auth, &target).await {
                        Ok(address) => Command::SwitchAccount(address),
                        Err(message) => {
                            if self
                                .emit(updates, Update::Error(message.into()))
                                .await
                                .is_err()
                            {
                                return Ok(None);
                            }
                            continue;
                        }
                    }
                }
                other => other,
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
                Command::Logout
                | Command::SwitchAccount(_)
                | Command::Retry
                | Command::SwitchHost(_) => {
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
            if self.emit(updates, update).await.is_err() {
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
        self.emit(updates, Update::Session(session)).await
    }

    async fn emit(&mut self, updates: &Sender<Update>, update: Update) -> Result<(), Error> {
        // This connection is the only producer. A nonempty FIFO still contains its last
        // send. A queued redraw reads the live session, including every newer frame.
        let redraw = if let Update::Session(session) = &update {
            let current = Arc::downgrade(session);
            if current.ptr_eq(&self.last_redraw)
                && !updates.is_empty()
                && !updates.is_full()
                && !updates.is_closed()
            {
                return Ok(());
            }
            current
        } else {
            Weak::new()
        };
        updates.send(update).await.map_err(|_| Error::Connection)?;
        self.last_redraw = redraw;
        Ok(())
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

    async fn publish(&mut self, updates: &Sender<Update>) -> Result<(), Error> {
        self.emit(updates, Update::Catalog(self.catalog.clone()))
            .await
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
        self.emit(updates, Update::Opening(selected.clone()))
            .await?;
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
        // Before publication, account actions belong to the previous connection.
        if matches!(command, Command::Retry | Command::SwitchHost(_)) {
            return Some(command);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_switch_from_an_old_connection_cannot_sign_out_a_new_account() {
        let (sender, commands) = async_channel::bounded(1);
        sender
            .try_send(Command::SwitchAccount("https://other.test".into()))
            .unwrap();
        assert!(pending_control(&commands).is_none());
    }

    #[test]
    fn a_logout_from_the_previous_connection_cannot_end_a_new_session() {
        let (sender, commands) = async_channel::bounded(1);
        sender.try_send(Command::Logout).unwrap();
        assert!(pending_control(&commands).is_none());
        assert!(commands.is_empty());
    }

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
    async fn queued_redraw_reads_the_latest_frames_without_crossing_a_reply_or_reopen() {
        let client = Client::new("http://127.0.0.1:12345", "unused").unwrap();
        let mut connection = Connection::new(client, Default::default());
        let (updates, receiver) = async_channel::bounded(8);
        let current = Arc::new(RwLock::new(Session::new("same")));
        connection.active = Some(current.clone());
        for seq in 1..=16 {
            current.write().unwrap().apply(SubscribeResponse {
                event: Some(SessionEvent {
                    session_id: "same".into(),
                    seq,
                    event: Some(session_event::Event::Notice(Default::default())),
                    ..Default::default()
                }),
                ..Default::default()
            });
            connection.redraw(current.clone(), &updates).await.unwrap();
            assert_eq!(receiver.len(), 1);
        }
        connection.emit(&updates, Update::Resolved).await.unwrap();
        connection.redraw(current.clone(), &updates).await.unwrap();
        let reopened = Arc::new(RwLock::new(Session::new("same")));
        connection.active = Some(reopened.clone());
        connection.redraw(reopened.clone(), &updates).await.unwrap();

        let Update::Session(first) = receiver.try_recv().unwrap() else {
            panic!("expected the pending redraw")
        };
        assert_eq!(first.read().unwrap().events().len(), 16);
        assert!(matches!(receiver.try_recv(), Ok(Update::Resolved)));
        assert!(
            matches!(receiver.try_recv(), Ok(Update::Session(data)) if Arc::ptr_eq(&data, &current))
        );
        assert!(
            matches!(receiver.try_recv(), Ok(Update::Session(data)) if Arc::ptr_eq(&data, &reopened))
        );
        assert!(receiver.is_empty());
    }

    #[tokio::test]
    async fn full_redraw_queue_still_backpressures_the_reader() {
        let client = Client::new("http://127.0.0.1:12345", "unused").unwrap();
        let mut connection = Connection::new(client, Default::default());
        let (updates, receiver) = async_channel::bounded(1);
        let current = Arc::new(RwLock::new(Session::new("same")));
        connection.active = Some(current.clone());
        connection.redraw(current.clone(), &updates).await.unwrap();
        let next = connection.redraw(current, &updates);
        tokio::pin!(next);
        tokio::select! {
            biased;
            _ = &mut next => panic!("redraw bypassed the queue limit"),
            first = receiver.recv() => assert!(matches!(first, Ok(Update::Session(_)))),
        }
        next.await.unwrap();
        assert!(matches!(receiver.try_recv(), Ok(Update::Session(_))));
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
