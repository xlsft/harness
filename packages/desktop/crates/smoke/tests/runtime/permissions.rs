use super::{Window, prompt};
use harness_actions::{Command, Update};
use harness_wire::harness::agent::v1::{
    RespondToPermissionRequest, respond_to_permission_request::Decision, session_event::Event,
    turn_finished,
};
use std::{fs, path::Path};

impl Window {
    pub(super) async fn check_permissions(&self, id: &str, project: &Path) {
        for (name, uuid, choice) in [
            (
                "denied.txt",
                "f0cccf1d-b170-4243-827c-7397b16292fc",
                Decision::Deny,
            ),
            (
                "approved.txt",
                "383da730-4084-45b6-99d7-624c2b538d22",
                Decision::Allow,
            ),
        ] {
            let file = project.join(name);
            self.submit(prompt(
                id.into(),
                uuid.into(),
                &format!("ide:write {name} hello"),
            ))
            .await;
            let mut sent = false;
            let mut pending = None;
            while !sent || pending.is_none() {
                match self.updates.recv().await.unwrap() {
                    Update::Sent(target) => {
                        assert_eq!(target, id);
                        sent = true;
                    }
                    Update::Catalog(_) => continue,
                    Update::Session(shared) => {
                        let session = shared.read().unwrap();
                        assert_eq!(session.id(), id);
                        pending = session.pending_permissions().next().cloned();
                    }
                    Update::Error(message) => panic!("write failed: {message}"),
                    _ => panic!("unexpected update while awaiting permission"),
                }
            }
            let request = pending.unwrap();
            assert_eq!(request.tool_name, "Write");
            assert!(request.input_json.contains(name));
            assert!(!file.exists());
            let reply = RespondToPermissionRequest {
                session_id: id.into(),
                request_id: request.request_id,
                decision: choice.into(),
                comment: "Smoke test decision".into(),
                ..Default::default()
            };
            self.submit(Command::Permission(reply.clone())).await;
            let mut resolved = false;
            let mut finished = false;
            while !resolved || !finished {
                match self.updates.recv().await.unwrap() {
                    Update::Resolved => resolved = true,
                    Update::Catalog(_) => continue,
                    Update::Session(shared) => {
                        let session = shared.read().unwrap();
                        let mut answered = false;
                        for frame in session.events() {
                            match &frame.event {
                                Some(Event::PermissionResolved(answer))
                                    if answer.request_id == reply.request_id =>
                                {
                                    assert_eq!(answer.decision(), choice);
                                    answered = true;
                                }
                                Some(Event::TurnFinished(turn)) if answered => {
                                    assert_eq!(turn.result(), turn_finished::Result::Success);
                                    assert!(session.pending_permissions().next().is_none());
                                    finished = true;
                                }
                                _ => {}
                            }
                        }
                    }
                    Update::Error(message) => panic!("permission failed: {message}"),
                    _ => panic!("unexpected update during permission"),
                }
            }
            self.submit(Command::Permission(reply)).await;
            assert!(matches!(self.response().await, Update::Error(_)));
            if choice == Decision::Allow {
                assert_eq!(fs::read_to_string(file).unwrap(), "hello");
            } else {
                assert!(!file.exists());
            }
        }
    }
}
