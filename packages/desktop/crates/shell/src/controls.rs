use gpui::{Context, Div, SharedString, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{MenuAnchor, MenuItem, Theme, menu, menu_item, row, tooltip};
use harness_wire::harness::{
    agent::v1::{
        InitializeResponse, PermissionMode, SessionFeature, SessionInfo, SetAcpModeRequest,
        SetEffortRequest, SetModelRequest, SetPermissionModeRequest,
    },
    llm::v1::Effort,
};
use harness_workspace::permission_mode_label;

use super::{Command, Shell};

fn supports(info: &SessionInfo, feature: SessionFeature) -> bool {
    !info.unsupported_features().any(|item| item == feature)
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

pub(super) fn labels<'a>(
    profile: Option<&'a InitializeResponse>,
    info: Option<&'a SessionInfo>,
) -> (&'a str, &'a str, &'a str) {
    if let Some(agent) = info.and_then(|i| i.acp.as_ref()) {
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
    let id = info
        .map(|i| i.model.as_str())
        .or_else(|| profile.map(|p| p.default_model.as_str()))
        .unwrap_or_default();
    let model = profile.and_then(|p| p.models.iter().find(|m| m.id == id));
    let name = model
        .map(|m| m.display_name.as_str())
        .filter(|name| !name.is_empty())
        .unwrap_or(id);
    let effort = match info {
        Some(info) if !supports(info, SessionFeature::Effort) => "",
        Some(info) => parse_effort(&info.effort)
            .map(effort_label)
            .unwrap_or(&info.effort),
        None => model.map_or("", |m| effort_label(m.default_effort())),
    };
    let mode = permission_mode_label(info.map(SessionInfo::permission_mode).unwrap_or_default());
    (name, effort, mode)
}

// Only the server policy controls availability. permission_modes is the shortcut cycle.
fn available_modes<'a>(
    profile: &'a InitializeResponse,
    info: &'a SessionInfo,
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
    .filter(|(mode, _)| {
        !profile
            .disabled_permission_modes()
            .any(|disabled| disabled == *mode)
            && (*mode != Auto || supports(info, SessionFeature::Classifier))
    })
}

fn choice(
    cx: &Context<Shell>,
    label: &str,
    description: &str,
    selected: bool,
    command: impl Fn(String) -> Command + 'static,
) -> MenuItem {
    let mut item = menu_item(label.to_owned()).selected(selected);
    if !description.is_empty() {
        item = item.description(description.to_owned());
    }
    item.on_click(cx.listener(move |this, _, _, cx| {
        if !selected && let Some(id) = this.selected.clone() {
            this.resolve(command(id), cx);
        }
    }))
}

fn fallback<'a>(value: &'a str, id: &'a str) -> &'a str {
    if value.is_empty() { id } else { value }
}

fn model_choices(
    info: &SessionInfo,
    profile: Option<&InitializeResponse>,
    cx: &Context<Shell>,
) -> Vec<MenuItem> {
    let item = |id: &str, name: &str, detail: &str, current: &str| {
        let engine = info.engine.clone();
        let model = id.to_owned();
        choice(
            cx,
            fallback(name, id),
            detail,
            current == id,
            move |session_id| {
                Command::SetModel(SetModelRequest {
                    session_id,
                    model: model.clone(),
                    engine: engine.clone(),
                })
            },
        )
    };
    if let Some(agent) = &info.acp {
        return agent
            .models
            .iter()
            .map(|m| item(&m.id, &m.name, &m.description, &agent.current_model_id))
            .collect();
    }
    let Some(profile) = profile.filter(|_| supports(info, SessionFeature::ModelCatalog)) else {
        return Vec::new();
    };
    if profile.models.is_empty() {
        return profile
            .model_ids
            .iter()
            .filter(|id| !info.remote || !id.starts_with("local:"))
            .map(|id| item(id, id, "", &info.model))
            .collect();
    }
    profile
        .models
        .iter()
        .filter(|m| !info.remote || !m.local)
        .map(|m| {
            item(
                &m.id,
                &m.display_name,
                fallback(&m.provider_name, &m.provider),
                &info.model,
            )
        })
        .collect()
}

fn effort_choices(
    info: &SessionInfo,
    profile: Option<&InitializeResponse>,
    cx: &Context<Shell>,
) -> Vec<MenuItem> {
    if !supports(info, SessionFeature::Effort) {
        return Vec::new();
    }
    if let Some(agent) = &info.acp {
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
                    cx,
                    fallback(&level.name, &level.id),
                    detail,
                    id == agent.current_effort_id,
                    move |session_id| {
                        Command::SetEffort(SetEffortRequest {
                            session_id,
                            level_id: id.clone(),
                            ..Default::default()
                        })
                    },
                )
            })
            .collect();
    }
    let current = parse_effort(&info.effort);
    profile
        .and_then(|p| p.models.iter().find(|m| m.id == info.model))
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
                        cx,
                        effort_label(level),
                        detail,
                        Some(level) == current,
                        move |session_id| {
                            Command::SetEffort(SetEffortRequest {
                                session_id,
                                effort: level as i32,
                                ..Default::default()
                            })
                        },
                    )
                })
        })
        .collect()
}

fn mode_choices(
    info: &SessionInfo,
    profile: Option<&InitializeResponse>,
    cx: &Context<Shell>,
) -> Vec<MenuItem> {
    if let Some(agent) = &info.acp {
        return agent
            .modes
            .iter()
            .map(|mode| {
                let id = mode.id.clone();
                choice(
                    cx,
                    fallback(&mode.name, &mode.id),
                    &mode.description,
                    id == agent.current_mode_id,
                    move |session_id| {
                        Command::SetAcpMode(SetAcpModeRequest {
                            session_id,
                            mode_id: id.clone(),
                        })
                    },
                )
            })
            .collect();
    }
    let current = match info.permission_mode() {
        PermissionMode::Unspecified => PermissionMode::Default,
        other => other,
    };
    profile
        .into_iter()
        .flat_map(|p| available_modes(p, info))
        .map(|(mode, detail)| {
            choice(
                cx,
                permission_mode_label(mode),
                detail,
                mode == current,
                move |session_id| {
                    Command::SetPermissionMode(SetPermissionModeRequest {
                        session_id,
                        mode: mode as i32,
                    })
                },
            )
        })
        .collect()
}

impl Shell {
    pub(super) fn session_controls(
        &self,
        info: &SessionInfo,
        theme: Theme,
        cx: &Context<Self>,
    ) -> Div {
        let profile = self.profile.as_deref();
        if info.acp.is_none() && !matches!(info.engine.as_str(), "" | "harness") {
            return row();
        }
        let (model, effort, mode) = labels(profile, Some(info));
        let picker = |id: &'static str,
                      label: &str,
                      title: &'static str,
                      choices: Vec<MenuItem>,
                      readonly: bool| {
            let disabled = self.busy() || readonly || choices.is_empty();
            let trigger = div()
                .id(id)
                .debug_selector(move || id.to_owned())
                .px(px(8.))
                .h(px(24.))
                .line_height(px(24.))
                .truncate()
                .max_w(px(if id == "composer-model" { 210. } else { 110. }))
                .text_color(if disabled { theme.dimmed } else { theme.strong })
                .when(!disabled, |view| view.hover(|view| view.bg(theme.hover)))
                .tooltip(tooltip(title))
                .child(fallback(label, title).to_owned());
            menu(
                SharedString::from(format!("{id}-{}", info.id)),
                trigger,
                theme,
            )
            .width(if id == "composer-effort" { 210. } else { 320. })
            .anchor(MenuAnchor::TopRight)
            .disabled(disabled)
            .items(choices)
        };
        let efforts = effort_choices(info, profile, cx);
        let modes = mode_choices(info, profile, cx);
        row()
            .min_w_0()
            .child(picker(
                "composer-model",
                model,
                tt("Model"),
                model_choices(info, profile, cx),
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
            .when(info.acp.is_none() || !modes.is_empty(), |row| {
                row.child(picker(
                    "composer-mode",
                    mode,
                    if info.acp.is_some() {
                        tt("Agent mode")
                    } else {
                        tt("Permission mode")
                    },
                    modes,
                    info.remote && info.acp.is_some(),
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
        let modes = available_modes(&profile, &info)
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
            labels(Some(&profile), None),
            ("Selected", tt("High"), tt("Ask"))
        );
        let info = SessionInfo {
            model: "m".into(),
            effort: "low".into(),
            permission_mode: PermissionMode::Plan as i32,
            ..Default::default()
        };
        assert_eq!(
            labels(Some(&profile), Some(&info)),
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
        assert_eq!(labels(None, Some(&info)), ("agent", "custom", "manual"));
    }
}
