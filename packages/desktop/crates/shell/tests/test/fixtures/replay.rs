use std::sync::{Arc, RwLock};

use async_channel::{Receiver, Sender, bounded};
use gpui::{Entity, TestAppContext, VisualTestContext};
use harness_session::{Apply, Catalog, Session};
use harness_shell::{Command, Shell, Update};
use harness_wire::harness::agent::v1::{
    PermissionRequest, SessionEvent, SessionInfo, SessionStatus, SubscribeResponse,
    session_event::Event,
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
        cx.update(harness_input::init);
        let (sender, commands) = bounded(4);
        let profile = super::profile::connected();
        let (events, updates) = bounded(profile.len());
        let (shell, cx) = cx.add_window_view(|window, cx| {
            Shell::new(
                sender,
                updates,
                Arc::new(Registry::default()),
                window,
                cx,
                |_, _| panic!("submitting a prompt must not resolve a file"),
            )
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

    pub fn open(&self, cx: &mut VisualTestContext) {
        self.events
            .try_send(Update::Opening("chat".into()))
            .unwrap();
        self.list(cx);
        self.apply(None, cx);
    }

    pub fn list(&self, cx: &mut VisualTestContext) {
        self.events
            .try_send(Update::Catalog(Catalog::new(vec![info()])))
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

    fn first_event(&self, event: Event, cx: &mut VisualTestContext) {
        let result = self.session.write().unwrap().apply(SubscribeResponse {
            event: Some(SessionEvent {
                seq: 1,
                session_id: "chat".into(),
                event: Some(event),
                ..Default::default()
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
}

fn info() -> SessionInfo {
    SessionInfo {
        id: "chat".into(),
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
