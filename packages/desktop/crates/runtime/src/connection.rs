use crate::{
    describe,
    reader::{Shared, follow},
};
use async_channel::{Receiver, Sender};
use harness_actions::{Command, Update};
use harness_locales::tt;
use harness_session::Session;
use harness_transport::{Client, Error};
use harness_wire::harness::{
    agent::v1::*,
    llm::v1::{ContentBlock, TextBlock, content_block::Block},
};
use harness_workspace::Registry;
use std::sync::{Arc, RwLock};
use tokio::task::JoinSet;

pub(super) struct Connection {
    client: Client,
    registry: Arc<Registry>,
    sessions: Vec<SessionInfo>,
    active: Option<Shared>,
    readers: JoinSet<Result<(), Error>>,
}

impl Connection {
    pub(super) fn new(client: Client, registry: Arc<Registry>) -> Self {
        Self {
            client,
            registry,
            sessions: Vec::new(),
            active: None,
            readers: JoinSet::new(),
        }
    }

    pub(super) async fn serve(
        mut self,
        commands: &Receiver<Command>,
        updates: &Sender<Update>,
    ) -> Result<Option<Command>, Error> {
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
        self.sessions = sessions?.sessions;
        let folders = folders?.folders;
        if updates
            .send(Update::Profile(Box::new(profile)))
            .await
            .is_err()
            || updates.send(Update::Folders(folders)).await.is_err()
        {
            return Ok(None);
        }

        if updates
            .send(Update::Connected(self.sessions.clone()))
            .await
            .is_err()
        {
            return Ok(None);
        }
        loop {
            let command = tokio::select! {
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
                Command::Deselect => {
                    self.readers.shutdown().await;
                    self.active = None;
                    continue;
                }
                Command::Logout | Command::Retry => {
                    self.readers.shutdown().await;
                    return Ok(Some(command));
                }
                Command::Open(id) => self.open(Some(id), String::new(), updates).await,
                Command::Create(cwd) => self.open(None, cwd, updates).await,
                command => self.apply(command).await,
            };
            let update = response.unwrap_or_else(|error| Update::Error(describe(error).into()));
            if updates.send(update).await.is_err() {
                return Ok(None);
            }
        }
    }

    async fn open(
        &mut self,
        id: Option<String>,
        mut cwd: String,
        updates: &Sender<Update>,
    ) -> Result<Update, Error> {
        let existing = id
            .as_ref()
            .and_then(|id| self.sessions.iter().find(|info| &info.id == id));
        if id.is_some() && existing.is_none() {
            return Ok(Update::Error(tt("Session unavailable").into()));
        }
        let info = if let Some(remote) = existing.filter(|info| info.remote) {
            remote.clone()
        } else {
            if let Some(info) = existing {
                cwd.clone_from(&info.cwd);
            }
            let info = self
                .client
                .create_session(CreateSessionRequest {
                    cwd,
                    resume_session_id: id.unwrap_or_default(),
                    ..Default::default()
                })
                .await?
                .session
                .ok_or(Error::Protocol)?;
            if existing.is_none() {
                self.sessions.insert(0, info.clone());
            }
            info
        };
        self.readers.shutdown().await;
        updates
            .send(Update::Opening(info.id.clone()))
            .await
            .map_err(|_| Error::Connection)?;
        let session = Arc::new(RwLock::new(Session::new(info.id)));
        self.active = Some(session.clone());
        self.readers.spawn(follow(
            self.client.clone(),
            session.clone(),
            updates.clone(),
        ));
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
            return Ok(Update::Error(
                tt("This action is no longer available").into(),
            ));
        }
        match command {
            Command::Send {
                session_id,
                uuid,
                text,
            } => {
                self.client
                    .send_user_message(SendUserMessageRequest {
                        session_id: session_id.clone(),
                        uuid,
                        content: vec![ContentBlock {
                            block: Some(Block::Text(TextBlock {
                                text,
                                ..Default::default()
                            })),
                        }],
                        ..Default::default()
                    })
                    .await?;
                return Ok(Update::Sent(session_id));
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
                    return Ok(Update::Error(tt("Message already sent").into()));
                }
            }
            _ => unreachable!("only session mutations pass the eligibility check"),
        }
        Ok(Update::Resolved)
    }
}
