use gpui::{Context, Task};
use harness_actions::Service;
use harness_locales::tt;
use harness_wire::harness::agent::v1::{
    CheckSshHostKeyRequest, CheckSshHostKeyResponse, ConnectCloudInstanceRequest,
    ConnectSshHostRequest, ConnectSshHostResponse, ForgetSshHostKeyRequest, SshConnection,
    SshHostKeyStatus, TrustSshHostKeyRequest,
};

use super::{Page, Remote, name};

pub(super) struct Attempt {
    pub(super) id: String,
    pub(super) title: String,
    pub(super) phase: Phase,
    task: Option<Task<()>>,
}

pub(super) enum Phase {
    Pending,
    Trust(CheckSshHostKeyResponse),
    Changed,
    ConfirmForget,
    Progress(String, Option<ConnectSshHostResponse>),
    Failed(String),
}

pub(super) enum Action {
    Check,
    Forget,
    Trust,
}

enum Proceed {
    Cloud(String),
    Verify { forget: bool },
    Trust(TrustSshHostKeyRequest),
}

impl Remote {
    pub(super) fn connect(&mut self, id: String, cx: &mut Context<Self>) {
        if self.ctx.active_host(cx).as_ref() == Some(&id) {
            return;
        }
        let title = if let Some(instance) = id.strip_prefix("cloud:") {
            let Some(machine) = self
                .cloud
                .list
                .as_ref()
                .and_then(|list| list.instances.iter().find(|item| item.id == instance))
            else {
                return;
            };
            machine.name.clone()
        } else {
            let Some(host) = self.host(&id) else { return };
            name(host).to_owned()
        };
        self.error = None;
        self.page = Page::Connect(Box::new(Attempt {
            id,
            title,
            phase: Phase::Pending,
            task: None,
        }));
        self.proceed(Action::Check, cx);
    }

    pub(super) fn proceed(&mut self, action: Action, cx: &mut Context<Self>) {
        let Page::Connect(attempt) = &mut self.page else {
            return;
        };
        if attempt.task.is_some() {
            return;
        }
        let id = attempt.id.clone();
        let next = match (action, &attempt.phase) {
            (Action::Check, Phase::Pending | Phase::Failed(_)) => {
                if let Some(instance) = id.strip_prefix("cloud:") {
                    if !self.cloud.available(instance) {
                        attempt.phase = Phase::Failed(tt("common.status.unavailable").into());
                        cx.notify();
                        return;
                    }
                    Proceed::Cloud(instance.to_owned())
                } else {
                    Proceed::Verify { forget: false }
                }
            }
            (Action::Forget, Phase::Changed) => {
                attempt.phase = Phase::ConfirmForget;
                cx.notify();
                return;
            }
            (Action::Forget, Phase::ConfirmForget) => Proceed::Verify { forget: true },
            (Action::Trust, Phase::Trust(check)) => Proceed::Trust(TrustSshHostKeyRequest {
                id: id.clone(),
                fingerprint: check.fingerprint.clone(),
            }),
            _ => return,
        };
        attempt.phase = Phase::Pending;
        let service = self.ctx.service.clone();
        attempt.task = Some(cx.spawn(async move |view, cx| {
            let result = run(&service, &id, next, |phase| {
                let _ = view.update(cx, |this, cx| {
                    if let Page::Connect(attempt) = &mut this.page {
                        attempt.phase = phase;
                        cx.notify();
                    }
                });
            })
            .await;
            let _ = view.update(cx, |this, cx| {
                let Page::Connect(attempt) = &mut this.page else {
                    return;
                };
                attempt.task = None;
                match result {
                    Ok(Some(review)) => attempt.phase = review,
                    Ok(None) => this.enter(Some(id), cx),
                    Err(error) => attempt.phase = Phase::Failed(error),
                }
                cx.notify();
            });
        }));
        cx.notify();
    }
}

fn review(check: CheckSshHostKeyResponse) -> Option<Phase> {
    match check.status() {
        SshHostKeyStatus::Verified => None,
        SshHostKeyStatus::Unknown
            if !check.fingerprint.trim().is_empty()
                && check.fingerprints.join("\n") == check.fingerprint =>
        {
            Some(Phase::Trust(check))
        }
        SshHostKeyStatus::Changed => Some(Phase::Changed),
        _ => Some(Phase::Failed(tt("remote.key.unverified").into())),
    }
}

// Credentials never enter pane state. The runtime resolves the endpoint again by host ID.
fn ready(stage: &str, connection: Option<SshConnection>, id: &str) -> Result<bool, String> {
    match (stage, connection) {
        ("ready", Some(connection)) if connection.host_id == id => Ok(true),
        ("ready", _) | (_, Some(_)) => Err(tt("common.status.disconnected").into()),
        _ => Ok(false),
    }
}

async fn run(
    service: &Service,
    id: &str,
    next: Proceed,
    mut progress: impl FnMut(Phase),
) -> Result<Option<Phase>, String> {
    let mut connected = false;
    match next {
        Proceed::Cloud(instance_id) => {
            let mut stream = service
                .connect_cloud_instance(ConnectCloudInstanceRequest {
                    instance_id,
                    origin: String::new(),
                })
                .await?;
            while let Some(stage) = stream.next().await? {
                connected = ready(&stage.stage, stage.connection, id)?;
                if !connected {
                    progress(Phase::Progress(stage.message, None));
                }
            }
            return finish(connected);
        }
        Proceed::Verify { forget } => {
            if forget {
                service
                    .forget_ssh_host_key(ForgetSshHostKeyRequest { id: id.into() })
                    .await?;
            }
            let check = service
                .check_ssh_host_key(CheckSshHostKeyRequest { id: id.into() })
                .await?;
            if let Some(review) = review(check) {
                return Ok(Some(review));
            }
        }
        Proceed::Trust(request) => {
            service.trust_ssh_host_key(request).await?;
        }
    }
    let mut stream = service
        .connect_ssh_host(ConnectSshHostRequest {
            id: id.into(),
            origin: String::new(),
        })
        .await?;
    let mut code = None;
    while let Some(mut stage) = stream.next().await? {
        connected = ready(&stage.stage, stage.connection.take(), id)?;
        if !connected {
            let message = std::mem::take(&mut stage.message);
            if stage.stage != "sign_in" {
                code = None;
            } else if !stage.user_code.is_empty() {
                code = Some(stage);
            }
            progress(Phase::Progress(message, code.clone()));
        }
    }
    finish(connected)
}

fn finish(connected: bool) -> Result<Option<Phase>, String> {
    if !connected {
        return Err(tt("common.status.disconnected").into());
    }
    Ok(None)
}

#[cfg(test)]
#[path = "test/fixtures/connect.rs"]
mod tests;
