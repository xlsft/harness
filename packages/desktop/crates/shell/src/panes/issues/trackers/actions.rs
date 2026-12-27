use super::*;
use gpui::Timer;
use std::time::Duration;

const AUTH_POLL: Duration = Duration::from_millis(1500);

pub(super) fn input(saved: &TrackerConnection) -> TrackerConnectionInput {
    TrackerConnectionInput {
        id: saved.id.clone(),
        provider: saved.provider.clone(),
        name: saved.name.clone(),
        base_url: saved.base_url.clone(),
        auth: saved.auth,
        login: saved.login.clone(),
        oauth_client_id: saved.oauth_client_id.clone(),
        enabled: saved.enabled,
        allow_private_network: saved.allow_private_network,
        options: saved.options.clone(),
        ..Default::default()
    }
}

impl Trackers {
    fn editable(&self) -> bool {
        self.directory.data().is_some_and(Directory::editable) && !self.change.loading()
    }

    fn mutate(
        &mut self,
        request: impl Future<Output = Result<(), String>> + 'static,
        cx: &mut Context<Self>,
    ) {
        if !self.editable() {
            return;
        }
        self.change.load_then(
            cx,
            |this| &mut this.change,
            async move {
                request.await?;
                Ok(String::new())
            },
            |this, cx| {
                this.reset(cx);
                this.load(cx);
            },
        );
    }

    pub(super) fn save(&mut self, input: TrackerConnectionInput, cx: &mut Context<Self>) {
        let service = self.ctx.service.clone();
        let local = self.scope == TrackerConnectionScope::Device;
        self.mutate(
            async move {
                let connection = Some(input);
                if local {
                    service
                        .save_local_tracker_connection(agent::SaveLocalTrackerConnectionRequest {
                            connection,
                        })
                        .await?;
                } else {
                    service
                        .put_tracker_connection(library::PutTrackerConnectionRequest { connection })
                        .await?;
                }
                Ok(())
            },
            cx,
        );
    }

    pub(super) fn remove(&mut self, cx: &mut Context<Self>) {
        let Some((id, confirmation)) = &self.removal else {
            return;
        };
        if !confirmation.valid(cx) {
            return;
        }
        let service = self.ctx.service.clone();
        let local = self.scope == TrackerConnectionScope::Device;
        let id = id.clone();
        self.mutate(
            async move {
                if local {
                    service
                        .delete_local_tracker_connection(
                            agent::DeleteLocalTrackerConnectionRequest { id },
                        )
                        .await?;
                } else {
                    service
                        .delete_tracker_connection(library::DeleteTrackerConnectionRequest { id })
                        .await?;
                }
                Ok(())
            },
            cx,
        );
    }

    pub(super) fn test(
        &mut self,
        id: String,
        draft: Option<TrackerConnectionInput>,
        cx: &mut Context<Self>,
    ) {
        if !self.editable() {
            return;
        }
        let service = self.ctx.service.clone();
        let local = self.scope == TrackerConnectionScope::Device;
        self.authorizing = false;
        self.change.load(cx, |this| &mut this.change, async move {
            let (ok, error, login, name) = if local {
                let result = service
                    .test_local_tracker_connection(agent::TestLocalTrackerConnectionRequest {
                        id,
                        draft,
                    })
                    .await?;
                (result.ok, result.error, result.login, result.display_name)
            } else {
                let result = service
                    .test_tracker_connection(library::TestTrackerConnectionRequest { id, draft })
                    .await?;
                (result.ok, result.error, result.login, result.display_name)
            };
            if !ok {
                return Err(if error.is_empty() {
                    tt("trackers.status.failed").into()
                } else {
                    error
                });
            }
            let identity = if name.is_empty() { login } else { name };
            Ok(if identity.is_empty() {
                tt("common.status.working").into()
            } else {
                format_tt("trackers.status.signedIn", &[&identity])
            })
        });
    }

    pub(super) fn authorize(&mut self, connection_id: String, cx: &mut Context<Self>) {
        if !self.editable() {
            return;
        }
        self.authorizing = true;
        let service = self.ctx.service.clone();
        let app = cx.to_async();
        let local = self.scope == TrackerConnectionScope::Device;
        self.change.load_then(
            cx,
            |this| &mut this.change,
            async move {
                let (address, flow) = if local {
                    let result = service
                        .start_local_tracker_oauth(agent::StartLocalTrackerOAuthRequest {
                            connection_id,
                        })
                        .await?;
                    (result.authorize_url, Some(result.flow_id))
                } else {
                    let result = service
                        .start_tracker_oauth(library::StartTrackerOAuthRequest { connection_id })
                        .await?;
                    (result.authorize_url, None)
                };
                let failed = tt("auth.error.signIn");
                if !harness_links::browser_address(&address)
                    || flow.as_ref().is_some_and(String::is_empty)
                {
                    return Err(failed.into());
                }
                app.update(|cx| cx.open_url(&address))
                    .map_err(|_| failed.to_owned())?;
                let Some(flow_id) = flow else {
                    return Ok(tt("trackers.status.afterSignIn").into());
                };
                loop {
                    Timer::after(AUTH_POLL).await;
                    let status = service
                        .get_local_tracker_oauth(agent::GetLocalTrackerOAuthRequest {
                            flow_id: flow_id.clone(),
                        })
                        .await?;
                    if status.done {
                        return if status.error.is_empty() {
                            Ok(tt("common.status.working").into())
                        } else {
                            Err(status.error)
                        };
                    }
                }
            },
            move |this, cx| {
                this.authorizing = false;
                if local {
                    this.load(cx);
                }
            },
        );
    }
}
