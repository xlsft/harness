mod catalog;
mod cycle;

pub(crate) use catalog::{
    effort_items, effort_label, fit_effort, model_items, parse_effort, picker,
};

use gpui::{Context, Div, SharedString, prelude::*};
use harness_locales::tt;
use harness_ui::{MenuItem, Theme, row};
use harness_wire::harness::{
    agent::v1::{
        CreateSessionRequest, InitializeResponse, PermissionMode, SessionFeature, SessionInfo,
        SetAcpModeRequest, SetEffortRequest, SetModelRequest, SetPermissionModeRequest,
    },
    llm::v1::Effort,
};
use harness_workspace::permission_mode_label;

use super::{Command, Shell};

#[derive(Clone, Copy)]
enum Target<'a> {
    Draft(&'a CreateSessionRequest),
    Active(&'a SessionInfo),
}

impl<'a> Target<'a> {
    fn session(self) -> Option<&'a SessionInfo> {
        match self {
            Self::Draft(_) => None,
            Self::Active(info) => Some(info),
        }
    }

    fn supports(self, feature: SessionFeature) -> bool {
        self.session()
            .is_none_or(|info| !info.unsupported_features().any(|item| item == feature))
    }

    fn model(self, profile: Option<&'a InitializeResponse>) -> &'a str {
        match self {
            Self::Draft(request) if request.model.is_empty() => {
                profile.map_or("", |p| &p.default_model)
            }
            Self::Draft(request) => &request.model,
            Self::Active(info) => &info.model,
        }
    }

    fn effort(self, profile: Option<&InitializeResponse>) -> Option<Effort> {
        match self {
            Self::Draft(request) if request.effort() == Effort::Unspecified => {
                let model_id = self.model(profile);
                profile?
                    .models
                    .iter()
                    .find(|m| m.id == model_id)
                    .map(|m| m.default_effort())
            }
            Self::Draft(request) => {
                let id = self.model(profile);
                let model = profile?.models.iter().find(|m| m.id == id)?;
                fit_effort(request.effort(), model)
            }
            Self::Active(info) => parse_effort(&info.effort),
        }
    }

    fn mode(self) -> PermissionMode {
        let mode = match self {
            Self::Draft(request) => request.permission_mode(),
            Self::Active(info) => info.permission_mode(),
        };
        if mode == PermissionMode::Unspecified {
            PermissionMode::Default
        } else {
            mode
        }
    }
}

fn labels<'a>(
    profile: Option<&'a InitializeResponse>,
    target: Target<'a>,
) -> (&'a str, &'a str, &'a str) {
    if let Some(agent) = target.session().and_then(|i| i.acp.as_ref()) {
        let model = agent.models.iter().find(|m| m.id == agent.current_model_id);
        let effort = agent
            .efforts
            .iter()
            .find(|e| e.id == agent.current_effort_id);
        let mode = agent.modes.iter().find(|m| m.id == agent.current_mode_id);
        return (
            model.map_or(&agent.current_model_id, |m| &m.name),
            effort.map_or(&agent.current_effort_id, |e| &e.name),
            mode.map_or(&agent.current_mode_id, |m| &m.name),
        );
    }
    let id = target.model(profile);
    let model = profile.and_then(|p| p.models.iter().find(|m| m.id == id));
    let name = model
        .map(|m| m.display_name.as_str())
        .filter(|name| !name.is_empty())
        .unwrap_or(id);
    let effort = if target.supports(SessionFeature::Effort) {
        target
            .effort(profile)
            .map(effort_label)
            .unwrap_or_else(|| target.session().map_or("", |info| &info.effort))
    } else {
        ""
    };
    let mode = permission_mode_label(target.mode());
    (name, effort, mode)
}

// Only the server policy controls availability. permission_modes is the shortcut cycle.
fn available_modes<'a>(
    profile: &'a InitializeResponse,
    target: Target<'a>,
) -> impl Iterator<Item = (PermissionMode, &'static str)> + 'a {
    use PermissionMode::*;
    [
        (Default, tt("Approve every edit and command")),
        (AcceptEdits, tt("File edits auto, commands ask")),
        (Auto, tt("Safe actions auto, risky ones ask")),
        (Plan, tt("Read only, produce a plan")),
        (
            BypassPermissions,
            tt("Permission prompts off. The OS sandbox stays as set"),
        ),
    ]
    .into_iter()
    .filter(move |(mode, _)| {
        !profile
            .disabled_permission_modes()
            .any(|disabled| disabled == *mode)
            && (*mode != Auto || target.supports(SessionFeature::Classifier))
    })
}

fn choice(
    target: Target<'_>,
    cx: &Context<Shell>,
    label: &str,
    description: &str,
    selected: bool,
    apply: impl Fn(&mut Shell, &mut Context<Shell>) + Clone + 'static,
) -> MenuItem {
    catalog::option(
        label,
        description,
        (),
        selected,
        cx,
        on_choice(target, move |this, (), cx| apply(this, cx)),
    )
}

fn on_choice<V, F: Fn(&mut Shell, V, &mut Context<Shell>) + Clone + 'static>(
    target: Target<'_>,
    apply: F,
) -> impl Fn(&mut Shell, V, &mut Context<Shell>) + Clone + use<V, F> {
    let session_id = target.session().map(|info| info.id.clone());
    move |this, value, cx| {
        if !this.busy() && this.selected == session_id {
            apply(this, value, cx);
            cx.notify();
        }
    }
}

fn fallback<'a>(value: &'a str, id: &'a str) -> &'a str {
    if value.is_empty() { id } else { value }
}

fn model_choices(
    target: Target<'_>,
    profile: Option<&InitializeResponse>,
    cx: &Context<Shell>,
) -> Vec<MenuItem> {
    let engine = target.session().map(|info| info.engine.clone());
    let select = on_choice(target, move |this, model: String, cx| {
        if let Some(session_id) = &this.selected {
            this.resolve(
                Command::SetModel(SetModelRequest {
                    session_id: session_id.clone(),
                    model,
                    engine: engine.clone().unwrap_or_default(),
                }),
                cx,
            );
        } else {
            this.drafts.options.model = model;
            this.drafts.options.effort = Effort::Unspecified as i32;
        }
    });
    let item = |id: &str, name: &str, detail: &str, current: &str| {
        catalog::option(
            fallback(name, id),
            detail,
            id.to_owned(),
            current == id,
            cx,
            select.clone(),
        )
    };
    if let Some(agent) = target.session().and_then(|info| info.acp.as_ref()) {
        return agent
            .models
            .iter()
            .map(|m| item(&m.id, &m.name, &m.description, &agent.current_model_id))
            .collect();
    }
    let Some(profile) = profile.filter(|_| target.supports(SessionFeature::ModelCatalog)) else {
        return Vec::new();
    };
    let remote = target.session().is_some_and(|info| info.remote);
    let current = target.model(Some(profile));
    if profile.models.is_empty() {
        return profile
            .model_ids
            .iter()
            .filter(|id| !remote || !id.starts_with("local:"))
            .map(|id| item(id, id, "", current))
            .collect();
    }
    model_items(&profile.models, current, remote, cx, select)
}

fn effort_choices(
    target: Target<'_>,
    profile: Option<&InitializeResponse>,
    cx: &Context<Shell>,
) -> Vec<MenuItem> {
    if !target.supports(SessionFeature::Effort) {
        return Vec::new();
    }
    if let Some(agent) = target.session().and_then(|info| info.acp.as_ref()) {
        return agent
            .efforts
            .iter()
            .map(|level| {
                let id = level.id.clone();
                let detail = if id == agent.default_effort_id {
                    tt("Recommended")
                } else {
                    &level.description
                };
                choice(
                    target,
                    cx,
                    fallback(&level.name, &level.id),
                    detail,
                    id == agent.current_effort_id,
                    move |this, cx| {
                        if let Some(session_id) = this.selected.clone() {
                            this.resolve(
                                Command::SetEffort(SetEffortRequest {
                                    session_id,
                                    level_id: id.clone(),
                                    ..Default::default()
                                }),
                                cx,
                            );
                        }
                    },
                )
            })
            .collect();
    }
    let current = target.effort(profile);
    let model_id = target.model(profile);
    let Some(model) = profile.and_then(|p| p.models.iter().find(|m| m.id == model_id)) else {
        return Vec::new();
    };
    effort_items(
        model,
        current,
        cx,
        on_choice(target, |this, level: Effort, cx| {
            if let Some(session_id) = this.selected.clone() {
                this.resolve(
                    Command::SetEffort(SetEffortRequest {
                        session_id,
                        effort: level as i32,
                        ..Default::default()
                    }),
                    cx,
                );
            } else {
                this.drafts.options.effort = level as i32;
            }
        }),
    )
}

fn mode_choices(
    target: Target<'_>,
    profile: Option<&InitializeResponse>,
    cx: &Context<Shell>,
) -> Vec<MenuItem> {
    if let Some(agent) = target.session().and_then(|info| info.acp.as_ref()) {
        return agent
            .modes
            .iter()
            .map(|mode| {
                let id = mode.id.clone();
                choice(
                    target,
                    cx,
                    fallback(&mode.name, &mode.id),
                    &mode.description,
                    id == agent.current_mode_id,
                    move |this, cx| {
                        if let Some(session_id) = this.selected.clone() {
                            this.resolve(
                                Command::SetAcpMode(SetAcpModeRequest {
                                    session_id,
                                    mode_id: id.clone(),
                                }),
                                cx,
                            );
                        }
                    },
                )
            })
            .collect();
    }
    let current = target.mode();
    profile
        .into_iter()
        .flat_map(|p| available_modes(p, target))
        .map(|(mode, detail)| {
            choice(
                target,
                cx,
                permission_mode_label(mode),
                detail,
                mode == current,
                move |this, cx| {
                    if let Some(session_id) = this.selected.clone() {
                        this.resolve(
                            Command::SetPermissionMode(SetPermissionModeRequest {
                                session_id,
                                mode: mode as i32,
                            }),
                            cx,
                        );
                    } else {
                        this.drafts.options.permission_mode = mode as i32;
                    }
                },
            )
        })
        .collect()
}

impl Shell {
    pub(super) fn session_controls(
        &self,
        info: Option<&SessionInfo>,
        theme: Theme,
        cx: &Context<Self>,
    ) -> Div {
        let profile = self.profile.as_deref();
        if info.is_some_and(|info| {
            info.acp.is_none() && !matches!(info.engine.as_str(), "" | "harness")
        }) {
            return row();
        }
        let target = info.map_or(Target::Draft(&self.drafts.options), Target::Active);
        let acp = info.is_some_and(|info| info.acp.is_some());
        let (model, effort, mode) = labels(profile, target);
        let efforts = effort_choices(target, profile, cx);
        let modes = mode_choices(target, profile, cx);
        row().min_w_0().child(
            row()
                .id(SharedString::from(format!(
                    "controls-{}",
                    info.map_or("", |s| &s.id)
                )))
                .min_w_0()
                .child(picker(
                    "composer-model",
                    model,
                    tt("Model"),
                    model_choices(target, profile, cx),
                    self.busy(),
                    theme,
                ))
                .when(!efforts.is_empty(), |row| {
                    row.child(picker(
                        "composer-effort",
                        effort,
                        tt("Effort"),
                        efforts,
                        self.busy(),
                        theme,
                    ))
                })
                .when(!acp || !modes.is_empty(), |row| {
                    row.child(picker(
                        "composer-mode",
                        mode,
                        if acp {
                            tt("Agent mode")
                        } else {
                            tt("Permission mode")
                        },
                        modes,
                        self.busy() || acp && info.is_some_and(|info| info.remote),
                        theme,
                    ))
                }),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_wire::harness::agent::v1::{AcpSessionState, ModelInfo};

    #[test]
    fn menu_respects_server_policy_and_classifier_support_independently_of_shortcuts() {
        use PermissionMode::{AcceptEdits, BypassPermissions, Plan};
        let profile = InitializeResponse {
            permission_modes: vec![PermissionMode::Default as i32],
            disabled_permission_modes: vec![AcceptEdits as i32],
            ..Default::default()
        };
        let info = SessionInfo {
            unsupported_features: vec![SessionFeature::Classifier as i32],
            ..Default::default()
        };
        let modes = available_modes(&profile, Target::Active(&info))
            .map(|(mode, _)| mode)
            .collect::<Vec<_>>();
        assert_eq!(modes, [PermissionMode::Default, Plan, BypassPermissions]);
    }

    #[test]
    fn defaults_come_from_the_selected_catalog_entry() {
        let profile = InitializeResponse {
            default_model: "m".into(),
            models: vec![ModelInfo {
                id: "m".into(),
                display_name: "Selected".into(),
                default_effort: Effort::High as i32,
                ..Default::default()
            }],
            ..Default::default()
        };
        assert_eq!(
            labels(
                Some(&profile),
                Target::Draft(&CreateSessionRequest::default())
            ),
            ("Selected", tt("High"), tt("Ask"))
        );
        let info = SessionInfo {
            model: "m".into(),
            effort: "low".into(),
            permission_mode: PermissionMode::Plan as i32,
            ..Default::default()
        };
        assert_eq!(
            labels(Some(&profile), Target::Active(&info)),
            ("Selected", tt("Low"), tt("Plan"))
        );
    }

    #[test]
    fn agent_specific_choices_are_never_replaced_with_harness_defaults() {
        let info = SessionInfo {
            acp: Some(AcpSessionState {
                current_model_id: "agent".into(),
                current_mode_id: "manual".into(),
                current_effort_id: "custom".into(),
                ..Default::default()
            }),
            ..Default::default()
        };
        assert_eq!(
            labels(None, Target::Active(&info)),
            ("agent", "custom", "manual")
        );
    }
}
