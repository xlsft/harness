use std::sync::{Arc, RwLock};

use async_channel::{Receiver, Sender, bounded};
use gpui::{Entity, TestAppContext, VisualTestContext};
use harness_session::{Apply, Catalog, Session};
use harness_shell::{Command, Shell, Update};
use harness_wire::harness::agent::v1::{
    AcpEffort, AcpMode, AcpModel, AcpSessionState, PermissionMode, PermissionRequest, SessionEvent,
    SessionInfo, SessionStatus, SubscribeResponse, session_event::Event,
};
use harness_workspace::Registry;

pub struct Replay {
    pub shell: Entity<Shell>,
    pub commands: Receiver<Command>,
    events: Sender<Update>,
    session: Arc<RwLock<Session>>,
}

impl Replay {
    pub fn start(cx: &mut TestAppContext) -> (Self, &mut VisualTestContext) {
        Self::configure(cx, |shell, _| shell)
    }

    pub fn configure(
        cx: &mut TestAppContext,
        setup: impl FnOnce(Shell, &mut gpui::Context<Shell>) -> Shell,
    ) -> (Self, &mut VisualTestContext) {
        cx.update(harness_input::init);
        let (sender, commands) = bounded(4);
        let profile = super::profile::connected();
        let (events, updates) = bounded(profile.len());
        let (shell, cx) = cx.add_window_view(|window, cx| {
            let shell = Shell::new(
                sender,
                updates,
                Arc::new(Registry::default()),
                window,
                cx,
                |_, _| panic!("submitting a prompt must not resolve a file"),
            );
            setup(shell, cx)
        });
        for update in profile {
            events.try_send(update).unwrap();
        }
        cx.run_until_parked();
        (
            Self {
                shell,
                commands,
                events,
                session: Arc::new(RwLock::new(Session::new("chat"))),
            },
            cx,
        )
    }

    pub fn accounts(&self, managed: bool, cx: &mut VisualTestContext) {
        let recent = ["first", "other"]
            .into_iter()
            .map(|local| harness_actions::RecentAccount {
                server: "https://team.test/base".into(),
                email: format!("{local}@team.test"),
                name: local.into(),
                alias: None,
            })
            .collect();
        self.events
            .try_send(Update::Accounts { recent, managed })
            .unwrap();
        cx.run_until_parked();
    }

    pub fn open(&self, cx: &mut VisualTestContext) {
        self.events
            .try_send(Update::Opening("chat".into()))
            .unwrap();
        self.list(cx);
        self.apply(None, cx);
    }

    pub fn switch_host(&self, host: Option<&str>, cx: &mut VisualTestContext) {
        self.events
            .try_send(Update::Host(host.map(str::to_owned)))
            .unwrap();
        cx.run_until_parked();
        self.reconnect(cx);
    }

    pub fn connecting(&self, cx: &mut VisualTestContext) {
        self.events.try_send(Update::Connecting).unwrap();
        cx.run_until_parked();
    }

    pub fn reconnect_as(&self, server: &str, email: &str, cx: &mut VisualTestContext) {
        self.connecting(cx);
        for update in super::profile::connected_as(server, email) {
            self.events.try_send(update).unwrap();
        }
        cx.run_until_parked();
    }

    pub fn reconnect(&self, cx: &mut VisualTestContext) {
        self.connecting(cx);
        for update in super::profile::connected() {
            self.events.try_send(update).unwrap();
        }
        cx.run_until_parked();
    }

    pub fn list(&self, cx: &mut VisualTestContext) {
        self.catalog(vec![info()], cx);
    }

    pub fn catalog(&self, sessions: Vec<SessionInfo>, cx: &mut VisualTestContext) {
        self.events
            .try_send(Update::Catalog(Catalog::new(sessions)))
            .unwrap();
        cx.run_until_parked();
    }

    pub fn history(&self, cx: &mut VisualTestContext) {
        self.first_event(Event::SessionUpdated(Box::new(info())), cx);
    }

    pub fn permission(&self, cx: &mut VisualTestContext) {
        self.first_event(
            Event::PermissionRequest(PermissionRequest {
                request_id: "permission".into(),
                tool_use_id: "call".into(),
                tool_name: "Read".into(),
                input_json: r#"{"file_path":"README.md"}"#.into(),
                ..Default::default()
            }),
            cx,
        );
    }

    pub fn first_event(&self, event: Event, cx: &mut VisualTestContext) {
        self.event(1, event, cx);
    }

    pub fn event(&self, seq: i64, event: Event, cx: &mut VisualTestContext) {
        let result = self.session.write().unwrap().apply(SubscribeResponse {
            event: Some(SessionEvent {
                seq,
                session_id: "chat".into(),
                timestamp: if matches!(event, Event::SlashCommandResult(_)) {
                    chrono::Utc::now().to_rfc3339()
                } else {
                    String::new()
                },
                event: Some(event),
            }),
            ..Default::default()
        });
        assert_eq!(result, Apply::Applied);
        self.events
            .try_send(Update::Session(self.session.clone()))
            .unwrap();
        cx.run_until_parked();
    }

    pub fn finish(&self, cx: &mut VisualTestContext) {
        self.apply(Some(info()), cx);
    }

    pub fn finish_acp(&self, cx: &mut VisualTestContext) {
        let agent = AcpSessionState {
            agent_id: "demo".into(),
            current_model_id: "basic".into(),
            current_mode_id: "manual".into(),
            current_effort_id: "quick".into(),
            models: ["basic", "advanced"]
                .map(|id| AcpModel {
                    id: id.into(),
                    name: format!("Model {id}"),
                    ..Default::default()
                })
                .into(),
            efforts: ["quick", "deep"]
                .map(|id| AcpEffort {
                    id: id.into(),
                    name: format!("Think {id}"),
                    ..Default::default()
                })
                .into(),
            modes: ["manual", "review"]
                .map(|id| AcpMode {
                    id: id.into(),
                    name: format!("Mode {id}"),
                    ..Default::default()
                })
                .into(),
            ..Default::default()
        };
        self.apply(
            Some(SessionInfo {
                engine: "acp:demo".into(),
                model: agent.current_model_id.clone(),
                effort: String::new(),
                acp: Some(agent),
                ..info()
            }),
            cx,
        );
    }

    fn apply(&self, session: Option<SessionInfo>, cx: &mut VisualTestContext) {
        let result = self.session.write().unwrap().apply(SubscribeResponse {
            log_id: "log".into(),
            session,
            ..Default::default()
        });
        assert_eq!(result, Apply::Control);
        self.events
            .try_send(Update::Session(self.session.clone()))
            .unwrap();
        cx.run_until_parked();
    }

    pub fn signed_out(&self, server: &str, managed: bool, cx: &mut VisualTestContext) {
        self.login_form(server, managed, false, cx);
    }

    pub fn login_form(
        &self,
        server: &str,
        managed: bool,
        pending: bool,
        cx: &mut VisualTestContext,
    ) {
        self.events
            .try_send(Update::SignedOut {
                server: server.into(),
                managed,
                pending,
            })
            .unwrap();
        cx.run_until_parked();
    }

    pub fn verify(&self, uri: &str, cx: &mut VisualTestContext) {
        self.events
            .try_send(Update::Code {
                uri: uri.into(),
                code: "TEST-CODE".into(),
            })
            .unwrap();
        cx.run_until_parked();
    }

    pub fn fail(&self, cx: &mut VisualTestContext) {
        self.events
            .try_send(Update::Error("The agent timed out".into()))
            .unwrap();
        cx.run_until_parked();
    }

    pub fn acknowledge(&self, cx: &mut VisualTestContext) {
        self.events.try_send(Update::Sent("chat".into())).unwrap();
        cx.run_until_parked();
    }

    pub fn resolve(&self, cx: &mut VisualTestContext) {
        self.events.try_send(Update::Resolved).unwrap();
        cx.run_until_parked();
    }
}

fn info() -> SessionInfo {
    SessionInfo {
        id: "chat".into(),
        model: "local".into(),
        effort: "low".into(),
        permission_mode: PermissionMode::Default.into(),
        status: SessionStatus::Idle.into(),
        no_folder: true,
        ..Default::default()
    }
}

pub fn click(cx: &mut VisualTestContext, selector: &'static str) {
    let target = cx
        .debug_bounds(selector)
        .unwrap_or_else(|| panic!("missing control {selector}"))
        .center();
    cx.simulate_mouse_move(target, None, Default::default());
    cx.simulate_click(target, Default::default());
    cx.run_until_parked();
}

pub fn transcript_export(
    format: harness_wire::harness::agent::v1::ExportFormat,
) -> harness_wire::harness::agent::v1::ExportSessionResponse {
    use harness_wire::harness::agent::v1::{ExportFormat, ExportSessionResponse};

    let (name, media_type, bytes) = match format {
        ExportFormat::Markdown => ("chat.md", "text/markdown", "# Chat\n"),
        ExportFormat::Jsonl => (
            "chat.jsonl",
            "application/x-ndjson",
            "{\"role\":\"user\",\"content\":\"Hi\"}\n",
        ),
        ExportFormat::Unspecified => panic!("an export format is required"),
    };
    ExportSessionResponse {
        name: name.into(),
        media_type: media_type.into(),
        content: bytes.into(),
    }
}
