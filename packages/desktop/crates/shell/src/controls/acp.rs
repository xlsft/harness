//! ACP model IDs belong to their engine. Drafts use the agent catalog, active sessions use their own choices.
use std::time::Duration;

use gpui::Context;
use harness_wire::harness::agent::v1::{
    AcpAgent, AcpEffort, AcpMode, AcpModelsStatus, CreateSessionRequest, ListAcpAgentsRequest,
    ListAcpAgentsResponse, SessionFeature,
};

use super::{Shell, Target, fallback};

const PROBE_INTERVAL: Duration = Duration::from_millis(1500);

fn selected<'a>(
    response: &'a ListAcpAgentsResponse,
    request: &CreateSessionRequest,
) -> Option<&'a AcpAgent> {
    response
        .agents
        .iter()
        .find(|agent| agent.selectable && agent.engine == request.engine)
}

pub(super) fn choose_model(draft: &mut CreateSessionRequest, engine: String, model: String) {
    if engine != draft.engine {
        draft.permission_mode = Default::default();
    }
    draft.model = model;
    draft.engine = engine;
    draft.effort = Default::default();
    draft.acp_mode_id.clear();
    draft.acp_effort_id.clear();
}

fn reconcile(request: &mut CreateSessionRequest, response: &ListAcpAgentsResponse) {
    if request.engine.is_empty() || request.engine == "harness" {
        return;
    }
    let Some(agent) = selected(response, request) else {
        choose_model(request, String::new(), String::new());
        return;
    };
    if let Some(first) = agent.models.first()
        && !agent.models.iter().any(|model| model.id == request.model)
    {
        request.model = agent
            .models
            .iter()
            .find(|m| m.id == agent.current_model_id)
            .unwrap_or(first)
            .id
            .clone();
    }
    if !agent
        .modes
        .iter()
        .any(|mode| mode.id == request.acp_mode_id)
    {
        request.acp_mode_id.clear();
    }
    if agent
        .unsupported_features()
        .any(|f| f == SessionFeature::Effort)
        || !agent
            .efforts
            .iter()
            .any(|level| level.id == request.acp_effort_id)
    {
        request.acp_effort_id.clear();
    }
    if agent
        .unsupported_features()
        .any(|f| f == SessionFeature::Worktree)
    {
        request.worktree = None;
    }
}

impl Shell {
    pub(crate) fn refresh_agents(&mut self, refresh: bool, cx: &mut Context<Self>) {
        let agents = &self.controls.agents;
        let request = ListAcpAgentsRequest {
            refresh,
            cached_only: !refresh
                && agents.data().is_some_and(|response| {
                    !response
                        .agents
                        .iter()
                        .any(|agent| agent.models_status() == AcpModelsStatus::Failed)
                }),
        };
        self.load_agents(request, cx);
    }

    fn load_agents(&mut self, request: ListAcpAgentsRequest, cx: &mut Context<Self>) {
        self.controls.poll = None;
        let session = self.selected.clone();
        let service = self.service();
        self.controls.agents.refresh_then(
            cx,
            |this| &mut this.controls.agents,
            async move { service.list_acp_agents(request).await },
            move |this, cx| {
                let Some(response) = this.controls.agents.data() else {
                    return;
                };
                if this.selected != session {
                    return;
                }
                reconcile(&mut this.drafts.options, response);
                let probing = response
                    .agents
                    .iter()
                    .any(|agent| agent.models_status() == AcpModelsStatus::Probing);
                if this.suggestions_changed() {
                    this.refresh_slash(cx);
                }
                if !this.controls.watching || !probing {
                    return;
                }
                let delay = cx.background_executor().timer(PROBE_INTERVAL);
                this.controls.poll = Some(cx.spawn(async move |owner, cx| {
                    delay.await;
                    let _ = owner.update(cx, |this, cx| {
                        if this.controls.watching && this.selected == session {
                            this.load_agents(
                                ListAcpAgentsRequest {
                                    refresh: false,
                                    cached_only: true,
                                },
                                cx,
                            );
                        }
                    });
                }));
            },
        );
    }

    pub(super) fn draft_target(&self) -> Target<'_> {
        let draft = &self.drafts.options;
        Target::Draft(
            draft,
            self.controls
                .agents
                .data()
                .and_then(|response| selected(response, draft)),
        )
    }
}

impl<'a> Target<'a> {
    pub(super) fn acp_efforts(self) -> Option<(&'a [AcpEffort], &'a str, &'a str)> {
        match self {
            Self::Active(info) => {
                let agent = info.acp.as_ref()?;
                Some((
                    &agent.efforts,
                    &agent.current_effort_id,
                    &agent.default_effort_id,
                ))
            }
            Self::Draft(request, Some(agent)) => {
                let current = fallback(
                    &request.acp_effort_id,
                    fallback(&agent.default_effort_id, &agent.current_effort_id),
                );
                Some((&agent.efforts, current, &agent.default_effort_id))
            }
            Self::Draft(_, None) => None,
        }
    }

    pub(super) fn acp_modes(self) -> Option<(&'a [AcpMode], &'a str)> {
        match self {
            Self::Active(info) => {
                let agent = info.acp.as_ref()?;
                Some((&agent.modes, &agent.current_mode_id))
            }
            Self::Draft(request, Some(agent)) => Some((
                &agent.modes,
                fallback(&request.acp_mode_id, &agent.current_mode_id),
            )),
            Self::Draft(_, None) => None,
        }
    }

    pub(super) fn acp_labels(self) -> Option<(&'a str, &'a str, &'a str)> {
        let (models, current) = match self {
            Self::Draft(request, Some(agent)) => (&agent.models, request.model.as_str()),
            Self::Active(info) => {
                let agent = info.acp.as_ref()?;
                (&agent.models, agent.current_model_id.as_str())
            }
            Self::Draft(_, None) => return None,
        };
        let (efforts, level, _) = self.acp_efforts()?;
        let (modes, mode) = self.acp_modes()?;
        Some((
            models
                .iter()
                .find(|m| m.id == current)
                .map_or(current, |m| fallback(&m.name, current)),
            efforts
                .iter()
                .find(|e| e.id == level)
                .map_or(level, |e| fallback(&e.name, level)),
            modes
                .iter()
                .find(|m| m.id == mode)
                .map_or(mode, |m| fallback(&m.name, mode)),
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_wire::harness::agent::v1::{AcpModel, WorktreeOptions};

    #[test]
    fn refresh_keeps_the_engine_and_only_choices_it_still_supports() {
        let mut draft = CreateSessionRequest {
            model: "gone".into(),
            engine: "acp:demo".into(),
            acp_mode_id: "manual".into(),
            acp_effort_id: "slow".into(),
            worktree: Some(WorktreeOptions::default()),
            ..Default::default()
        };
        let mut response = ListAcpAgentsResponse {
            agents: vec![AcpAgent {
                selectable: true,
                engine: draft.engine.clone(),
                modes: vec![AcpMode {
                    id: "manual".into(),
                    ..Default::default()
                }],
                unsupported_features: vec![
                    SessionFeature::Effort as i32,
                    SessionFeature::Worktree as i32,
                ],
                ..Default::default()
            }],
            ..Default::default()
        };
        reconcile(&mut draft, &response);
        assert_eq!(draft.model, "gone");
        assert_eq!(draft.acp_mode_id, "manual");
        assert!(draft.acp_effort_id.is_empty());
        assert!(draft.worktree.is_none());
        response.agents[0].models.push(AcpModel {
            id: "fallback".into(),
            ..Default::default()
        });
        reconcile(&mut draft, &response);
        assert_eq!(draft.model, "fallback");
        response.agents[0].selectable = false;
        reconcile(&mut draft, &response);
        assert!(draft.engine.is_empty());
        assert!(draft.model.is_empty());
        assert!(draft.acp_mode_id.is_empty());
    }
}
