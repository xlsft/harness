//! Drive the desktop worker through the same bounded channels as the native window.
#[path = "runtime/changes.rs"]
mod changes;
mod common;
#[path = "runtime/permissions.rs"]
mod permissions;
#[path = "runtime/service.rs"]
mod service;

use async_channel::{Receiver, Sender, bounded};
use harness_actions::{Command, Update};
use harness_auth::Auth;
use harness_platform::Supervisor;
use harness_runtime::Desktop;
use harness_session::{Catalog, Session};
use harness_wire::harness::{
    agent::v1::{
        CreateSessionRequest, PermissionMode, SendUserMessageRequest, SessionInfo,
        SetEffortRequest, SetModelRequest, SetPermissionModeRequest, UpdateSessionRequest,
        session_event::Event, turn_finished,
    },
    llm::v1::{ContentBlock, Effort, TextBlock, content_block::Block},
};
use std::{
    env, fs,
    path::{Path, PathBuf},
    time::Duration,
};
use tokio::time::timeout;

const PROMPT_UUID: &str = "6f7d78da-eb91-4edb-a81b-b01c23c6d213";

fn prompt(session_id: String, uuid: String, text: &str) -> Command {
    Command::Send(SendUserMessageRequest {
        session_id,
        uuid,
        content: vec![ContentBlock {
            block: Some(Block::Text(TextBlock {
                text: text.into(),
                ..Default::default()
            })),
        }],
        ..Default::default()
    })
}

#[tokio::test]
#[ignore = "run crates/smoke/run.sh to build and start the isolated Go fixture"]
async fn sign_in_send_reconnect_and_sign_out() {
    let dir = PathBuf::from(env::var("HARNESS_SMOKE_DIR").unwrap());
    let binary = dir.join("harness-client");
    let home = dir.join("runtime-profile");
    let project = dir.join("project");
    fs::create_dir(&project).unwrap();
    let worker = Desktop {
        auth: Auth::new(&binary, env!("CARGO_PKG_VERSION")).with_home(&home),
        supervisor: Supervisor::new(&binary).with_home(&home),
        registry: Default::default(),
    };
    let (commands, receiver) = bounded(1);
    let (sender, updates) = bounded(2);
    let window = Window { commands, updates };
    timeout(Duration::from_secs(45), async {
        let handle = tokio::spawn(worker.run(receiver, sender));
        let server = common::gateway("HARNESS_SMOKE_IDE");
        window.sign_in(server.clone()).await;
        window.switch_account(server).await;
        let service = harness_actions::Service::new(window.commands.clone());
        let id = window.send_prompt(&project).await;
        window.check_features(&service, &id, &project).await;
        window.reconnect(&id, &project).await;
        window.check_features(&service, &id, &project).await;
        window.check_permissions(&id, &project).await;
        window
            .reopen(&id, &project, |session| {
                session.pending_permissions().next().is_none()
            })
            .await;
        window
            .during_queries(&id, changes::restore(&service, &id, &project))
            .await;
        window.configure(&id).await;
        window.organize(&id).await;
        window.submit(Command::Logout).await;
        assert!(matches!(window.response().await, Update::Connecting));
        assert!(matches!(window.response().await, Update::SignedOut { .. }));
        assert!(
            service
                .list_tasks(harness_wire::harness::agent::v1::ListTasksRequest { session_id: id })
                .await
                .is_err()
        );
        assert!(!home.join("credentials.json").exists());
        drop(window.updates);
        handle.await.unwrap();
        assert!(window.commands.is_closed());
    })
    .await
    .expect("desktop did not finish the session lifecycle");
}

struct Window {
    commands: Sender<Command>,
    updates: Receiver<Update>,
}

impl Window {
    async fn submit(&self, command: Command) {
        self.commands.send(command).await.expect("worker stopped");
    }

    async fn response(&self) -> Update {
        loop {
            match self.updates.recv().await.expect("worker stopped") {
                Update::Session(_) | Update::Catalog(_) => continue,
                Update::Offline(message) => panic!("agent went offline: {message}"),
                response => return response,
            }
        }
    }

    async fn switch_account(&self, gateway: String) {
        self.submit(Command::SwitchAccount("https://user@invalid.test".into()))
            .await;
        assert!(matches!(self.response().await, Update::Error(_)));

        // A second identity may use the same endpoint but always requires a fresh device login.
        self.submit(Command::SwitchAccount(gateway.clone())).await;
        assert!(matches!(self.response().await, Update::Connecting));
        assert!(matches!(self.response().await, Update::SignedOut {
            server, managed: false, pending: true
        } if server == gateway));
        assert!(matches!(self.response().await, Update::Code { code, .. } if code == "TEST-CODE"));
        assert!(self.connect(None).await.is_empty());
    }

    async fn sign_in(&self, gateway: String) {
        assert!(matches!(self.response().await, Update::Connecting));
        assert!(matches!(
            self.response().await,
            Update::SignedOut { managed: false, .. }
        ));
        self.submit(Command::Login(gateway.clone())).await;
        assert!(matches!(self.response().await, Update::Code { code, .. } if code == "TEST-CODE"));
        self.submit(Command::CancelLogin).await;
        assert!(matches!(self.response().await, Update::SignedOut { .. }));
        self.submit(Command::Login(gateway)).await;
        assert!(matches!(self.response().await, Update::Code { .. }));
        assert!(self.connect(None).await.is_empty());
    }

    async fn connect(&self, project: Option<&Path>) -> Catalog {
        assert!(matches!(self.response().await, Update::Connecting));
        assert!(matches!(
            self.response().await,
            Update::Accounts { managed: false, .. }
        ));
        assert!(matches!(self.response().await, Update::Profile(info)
            if info.model_ids.iter().any(|model| model == "fake-model")));
        let Update::Folders(recent) = self.response().await else {
            panic!("missing recent folders");
        };
        if let Some(path) = project {
            assert_eq!(recent.len(), 1);
            assert!(recent[0].exists);
            assert_eq!(
                Path::new(&recent[0].path).canonicalize().unwrap(),
                path.canonicalize().unwrap()
            );
        } else {
            assert!(recent.is_empty());
        }
        let Update::Connected(sessions) = self.response().await else {
            panic!("missing initial session list");
        };
        sessions
    }

    async fn send_prompt(&self, project: &Path) -> String {
        self.submit(Command::Create(Box::new(CreateSessionRequest {
            cwd: project.to_str().unwrap().into(),
            model: "fake-model".into(),
            effort: Effort::Low.into(),
            permission_mode: PermissionMode::Default.into(),
            ..Default::default()
        })))
        .await;
        let Update::Opening(id) = self.response().await else {
            panic!("missing session selection");
        };
        self.wait_for(&id, |session| {
            if !session.writable() {
                return false;
            }
            let info = session.info().expect("missing initial session metadata");
            assert_eq!(info.model, "fake-model");
            assert_eq!(info.effort, "low");
            assert_eq!(info.permission_mode(), PermissionMode::Default);
            true
        })
        .await;
        self.submit(prompt(id.clone(), PROMPT_UUID.into(), "hello"))
            .await;
        // Acknowledgement and streamed events may arrive in either order.
        let mut sent = false;
        let mut finished = false;
        while !sent || !finished {
            match self.updates.recv().await.unwrap() {
                Update::Sent(sent_id) => {
                    assert_eq!(sent_id, id);
                    sent = true;
                }
                Update::Catalog(catalog) => assert!(catalog.get(&id).is_some()),
                Update::Session(shared) => finished = completed(&shared.read().unwrap()),
                _ => panic!("unexpected worker response while sending"),
            }
        }
        id
    }

    async fn reconnect(&self, id: &str, project: &Path) {
        self.submit(Command::Deselect).await;
        self.submit(prompt(
            id.into(),
            "a9d93815-23c8-49de-9d55-0c8f51beaa3a".into(),
            "stale",
        ))
        .await;
        assert!(matches!(self.response().await, Update::Error(_)));
        self.reopen(id, project, completed).await;
        self.submit(prompt(
            "stale".into(),
            "fa4ae481-c22e-47d0-9365-251beb413647".into(),
            "wrong target",
        ))
        .await;
        assert!(matches!(self.response().await, Update::Error(_)));
    }

    async fn reopen(&self, id: &str, project: &Path, ready: impl Fn(&Session) -> bool) {
        self.submit(Command::Retry).await;
        let sessions = self.connect(Some(project)).await;
        assert_eq!(sessions.len(), 1);
        assert_eq!(sessions[0].id, id);
        self.submit(Command::Open("missing".into())).await;
        assert!(matches!(self.response().await, Update::Error(_)));
        self.submit(Command::Open(id.into())).await;
        assert!(matches!(self.response().await, Update::Opening(opened) if opened == id));
        self.wait_for(id, |session| {
            session.caught_up() && session.writable() && ready(session)
        })
        .await;
    }

    async fn configure(&self, id: &str) {
        for model in ["unavailable-model", "fake-model"] {
            self.submit(Command::SetModel(SetModelRequest {
                session_id: id.into(),
                model: model.into(),
                ..Default::default()
            }))
            .await;
            let result = self.response().await;
            if model == "fake-model" {
                assert!(matches!(result, Update::Resolved));
            } else {
                assert!(matches!(result, Update::Error(_)));
            }
        }
        self.submit(Command::SetEffort(SetEffortRequest {
            session_id: id.into(),
            effort: Effort::High.into(),
            ..Default::default()
        }))
        .await;
        self.expect_change(id, |info| {
            info.effort == "high" && info.model == "fake-model"
        })
        .await;
        self.submit(Command::SetPermissionMode(SetPermissionModeRequest {
            session_id: id.into(),
            mode: PermissionMode::Plan.into(),
        }))
        .await;
        self.expect_change(id, |info| info.permission_mode() == PermissionMode::Plan)
            .await;
    }

    async fn organize(&self, id: &str) {
        const TITLE: &str = "Review the project";
        self.submit(Command::UpdateSession(UpdateSessionRequest {
            session_id: id.into(),
            pinned: Some(true),
            title: Some(TITLE.into()),
            ..Default::default()
        }))
        .await;
        self.expect_change(id, |info| info.pinned && info.title == TITLE)
            .await;
        self.submit(Command::UpdateSession(UpdateSessionRequest {
            session_id: id.into(),
            pinned: Some(false),
            ..Default::default()
        }))
        .await;
        self.expect_change(id, |info| !info.pinned && info.title == TITLE)
            .await;
        self.submit(Command::UpdateSession(UpdateSessionRequest {
            session_id: id.into(),
            archived: Some(true),
            ..Default::default()
        }))
        .await;
        self.expect_change(id, |info| info.archived && info.title == TITLE)
            .await;
        self.submit(Command::SetEffort(SetEffortRequest {
            session_id: id.into(),
            effort: Effort::Low.into(),
            ..Default::default()
        }))
        .await;
        assert!(matches!(self.response().await, Update::Error(_)));
    }

    // Catalog changes may come from either the command reply or a later stream redraw.
    async fn expect_change(&self, id: &str, matches: impl Fn(&SessionInfo) -> bool) {
        let mut changed = false;
        let mut resolved = false;
        while !changed || !resolved {
            match self.updates.recv().await.expect("worker stopped") {
                Update::Resolved => resolved = true,
                Update::Catalog(catalog) => {
                    changed = matches(catalog.get(id).expect("session missing from catalog"))
                }
                Update::Session(_) => continue,
                Update::Error(message) | Update::Offline(message) => {
                    panic!("mutation failed: {message}")
                }
                _ => panic!("unexpected response to session mutation"),
            }
        }
    }

    async fn wait_for(&self, id: &str, ready: impl Fn(&Session) -> bool) {
        loop {
            let shared = match self.updates.recv().await.unwrap() {
                Update::Session(session) => session,
                Update::Catalog(catalog) => {
                    assert!(catalog.get(id).is_some());
                    continue;
                }
                _ => panic!("expected a session update"),
            };
            let session = shared.read().unwrap();
            assert_eq!(session.id(), id);
            if ready(&session) {
                return;
            }
        }
    }
}

fn completed(session: &Session) -> bool {
    let mut prompts = 0;
    let mut answers = 0;
    let mut finished = false;
    for frame in session.events() {
        match &frame.event {
            Some(Event::UserMessage(message)) => {
                assert_eq!(message.client_uuids, [PROMPT_UUID]);
                prompts += 1;
            }
            Some(Event::AssistantMessage(_)) => answers += 1,
            Some(Event::TurnFinished(turn)) => {
                assert_eq!(turn.result(), turn_finished::Result::Success);
                finished = true;
            }
            _ => {}
        }
    }
    if finished {
        assert_eq!((prompts, answers), (1, 1));
    }
    finished
}
