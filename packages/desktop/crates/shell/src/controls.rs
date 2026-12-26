mod cycle;

use gpui::{Context, Div, SharedString, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{MenuAnchor, MenuItem, Theme, icon, menu, menu_item, row, tooltip};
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
            Self::Draft(request) => Some(request.effort()),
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

fn parse_effort(name: &str) -> Option<Effort> {
    Effort::from_str_name(&format!("EFFORT_{}", name.to_ascii_uppercase()))
}

fn effort_label(level: Effort) -> &'static str {
    match level {
        Effort::Unspecified => "",
        Effort::Low => tt("Low"),
        Effort::Medium => tt("Medium"),
        Effort::High => tt("High"),
        Effort::Xhigh => tt("Extra high"),
        Effort::Max => tt("Max"),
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
    apply: impl Fn(&mut Shell, &mut Context<Shell>) + 'static,
) -> MenuItem {
    let session_id = target.session().map(|info| info.id.clone());
    let mut item = menu_item(label.to_owned()).selected(selected);
    if !description.is_empty() {
        item = item.description(description.to_owned());
    }
    item.on_click(cx.listener(move |this, _, _, cx| {
        if !selected && !this.busy() && this.selected == session_id {
            apply(this, cx);
            cx.notify();
        }
    }))
}

fn fallback<'a>(value: &'a str, id: &'a str) -> &'a str {
    if value.is_empty() { id } else { value }
}

fn model_choices(
    target: Target<'_>,
    profile: Option<&InitializeResponse>,
    cx: &Context<Shell>,
) -> Vec<MenuItem> {
    let item = |id: &str, name: &str, detail: &str, current: &str| {
        let engine = target.session().map(|info| info.engine.clone());
        let model = id.to_owned();
        choice(
            target,
            cx,
            fallback(name, id),
            detail,
            current == id,
            move |this, cx| {
                if let Some(session_id) = &this.selected {
                    this.resolve(
                        Command::SetModel(SetModelRequest {
                            session_id: session_id.clone(),
                            model: model.clone(),
                            engine: engine.clone().unwrap_or_default(),
                        }),
                        cx,
                    );
                } else {
                    this.drafts.options.model.clone_from(&model);
                    this.drafts.options.effort = Effort::Unspecified as i32;
                }
            },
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
    profile
        .models
        .iter()
        .filter(|m| !remote || !m.local)
        .map(|m| {
            item(
                &m.id,
                &m.display_name,
                fallback(&m.provider_name, &m.provider),
                current,
            )
        })
        .collect()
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
    profile
        .and_then(|p| p.models.iter().find(|m| m.id == model_id))
        .into_iter()
        .flat_map(|model| {
            model
                .efforts()
                .filter(|level| *level != Effort::Unspecified)
                .map(move |level| {
                    let detail = if level == model.default_effort() {
                        tt("Recommended")
                    } else {
                        ""
                    };
                    choice(
                        target,
                        cx,
                        effort_label(level),
                        detail,
                        Some(level) == current,
                        move |this, cx| {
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
                        },
                    )
                })
        })
        .collect()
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
        let picker = |id: &'static str,
                      label: &str,
                      title: &'static str,
                      choices: Vec<MenuItem>,
                      readonly: bool| {
            let disabled = self.busy() || readonly || choices.is_empty();
            let trigger = row()
                .gap(px(5.))
                .id(id)
                .debug_selector(move || id.to_owned())
                .px(px(8.))
                .h(px(24.))
                .line_height(px(24.))
                .truncate()
                .max_w(px(if id == "composer-model" { 210. } else { 110. }))
                .text_color(if disabled { theme.dimmed } else { theme.strong })
                .when(!disabled, |view| view.hover(|view| view.bg(theme.hover)))
                .when(info.is_none() && id == "composer-mode", |view| {
                    view.child(icon("shield", 13., theme.muted))
                })
                .tooltip(tooltip(title))
                .child(div().truncate().child(fallback(label, title).to_owned()));
            menu(
                SharedString::from(format!("{id}-{}", info.map_or("", |s| &s.id))),
                trigger,
                theme,
            )
            .width(if id == "composer-effort" { 210. } else { 320. })
            .anchor(MenuAnchor::TopRight)
            .disabled(disabled)
            .items(choices)
        };
        let efforts = effort_choices(target, profile, cx);
        let modes = mode_choices(target, profile, cx);
        row()
            .min_w_0()
            .child(picker(
                "composer-model",
                model,
                tt("Model"),
                model_choices(target, profile, cx),
                false,
            ))
            .when(!efforts.is_empty(), |row| {
                row.child(picker(
                    "composer-effort",
                    effort,
                    tt("Effort"),
                    efforts,
                    false,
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
                    acp && info.is_some_and(|info| info.remote),
                ))
            })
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
