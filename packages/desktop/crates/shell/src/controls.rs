mod acp;
mod catalog;
mod cycle;
mod models;

pub(super) use models::Models;

pub(crate) use catalog::{
    effort_items, effort_label, fit_effort, model_items, parse_effort, picker,
};

use gpui::{Context, Div, SharedString, prelude::*};
use harness_locales::tt;
use harness_ui::{MenuItem, Theme, row};
use harness_wire::harness::{
    agent::v1::{
        AcpAgent, CreateSessionRequest, InitializeResponse, PermissionMode, SessionFeature,
        SessionInfo, SetAcpModeRequest, SetEffortRequest, SetPermissionModeRequest,
    },
    llm::v1::Effort,
};
use harness_workspace::permission_mode_label;

use super::{Command, Shell};

#[derive(Clone, Copy)]
enum Target<'a> {
    Draft(&'a CreateSessionRequest, Option<&'a AcpAgent>),
    Active(&'a SessionInfo),
}

impl<'a> Target<'a> {
    fn session(self) -> Option<&'a SessionInfo> {
        match self {
            Self::Draft(..) => None,
            Self::Active(info) => Some(info),
        }
    }

    fn supports(self, feature: SessionFeature) -> bool {
        if let Self::Draft(_, Some(agent)) = self {
            return !agent.unsupported_features().any(|item| item == feature);
        }
        self.session()
            .is_none_or(|info| !info.unsupported_features().any(|item| item == feature))
    }

    fn model(self, profile: Option<&'a InitializeResponse>) -> &'a str {
        match self {
            Self::Draft(request, _) if request.model.is_empty() => {
                profile.map_or("", |p| &p.default_model)
            }
            Self::Draft(request, _) => &request.model,
            Self::Active(info) => &info.model,
        }
    }

    fn effort(self, profile: Option<&InitializeResponse>) -> Option<Effort> {
        let id = self.model(profile);
        let model = profile.and_then(|profile| profile.models.iter().find(|model| model.id == id));
        match self {
            Self::Draft(request, _) => {
                let model = model?;
                let chosen = request.effort();
                if chosen != Effort::Unspecified {
                    return fit_effort(chosen, model);
                }
                let recommended = model.default_effort();
                if recommended != Effort::Unspecified
                    && (model.efforts.is_empty()
                        || model.efforts().any(|level| level == recommended))
                {
                    return Some(recommended);
                }
                fit_effort(Effort::Medium, model)
            }
            Self::Active(info) => {
                let chosen = parse_effort(&info.effort)?;
                model
                    .and_then(|model| fit_effort(chosen, model))
                    .or(Some(chosen))
            }
        }
    }

    fn mode(self) -> PermissionMode {
        let mode = match self {
            Self::Draft(request, _) => request.permission_mode(),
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
    if let Some(labels) = target.acp_labels() {
        return labels;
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
        (Default, tt("composer.permissions.askHint")),
        (AcceptEdits, tt("composer.permissions.acceptEditsHint")),
        (Auto, tt("composer.permissions.autoHint")),
        (Plan, tt("composer.permissions.planHint")),
        (BypassPermissions, tt("composer.permissions.bypassHint")),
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

fn effort_choices(
    target: Target<'_>,
    profile: Option<&InitializeResponse>,
    cx: &Context<Shell>,
) -> Vec<MenuItem> {
    if !target.supports(SessionFeature::Effort) {
        return Vec::new();
    }
    if let Some((efforts, current, default)) = target.acp_efforts() {
        return efforts
            .iter()
            .map(|level| {
                let id = level.id.clone();
                let detail = if id == default {
                    tt("common.label.recommended")
                } else {
                    ""
                };
                choice(
                    target,
                    cx,
                    fallback(&level.name, &level.id),
                    detail,
                    id == current,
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
                        } else {
                            this.drafts.options.acp_effort_id.clone_from(&id);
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
    let theme = Theme::current();

    if let Some((modes, current)) = target.acp_modes() {
        return modes
            .iter()
            .map(|mode| {
                let id = mode.id.clone();
                choice(
                    target,
                    cx,
                    fallback(&mode.name, &mode.id),
                    &mode.description,
                    id == current,
                    move |this, cx| {
                        if let Some(session_id) = this.selected.clone() {
                            this.resolve(
                                Command::SetAcpMode(SetAcpModeRequest {
                                    session_id,
                                    mode_id: id.clone(),
                                }),
                                cx,
                            );
                        } else {
                            this.drafts.options.acp_mode_id.clone_from(&id);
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
            let item = choice(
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
            );
            match mode {
                PermissionMode::BypassPermissions => item.separated().danger(),
                PermissionMode::Plan => item.label_color(theme.cyan),
                _ => item,
            }
        })
        .collect()
}

impl Shell {
    pub(super) fn header_modes(&self, info: &SessionInfo, cx: &Context<Self>) -> Vec<MenuItem> {
        if info.acp.is_none() && !matches!(info.engine.as_str(), "" | "harness") {
            return Vec::new();
        }
        mode_choices(Target::Active(info), self.profile.as_deref(), cx)
    }

    pub(crate) fn open_model_picker(&mut self, cx: &mut Context<Self>) {
        self.controls.requested.set(Some(models::Picker::Model));
        cx.notify();
    }

    pub(crate) fn open_effort_picker(&mut self, cx: &mut Context<Self>) {
        self.controls.requested.set(Some(models::Picker::Effort));
        cx.notify();
    }

    pub(super) fn can_use_worktree(&self) -> bool {
        !self.folder.path().is_empty() && self.draft_target().supports(SessionFeature::Worktree)
    }

    pub(super) fn session_controls(&self, info: Option<&SessionInfo>, cx: &Context<Self>) -> Div {
        let requested = self.controls.requested.take();
        let profile = self.profile.as_deref();
        if info.is_some_and(|info| {
            info.acp.is_none() && !matches!(info.engine.as_str(), "" | "harness")
        }) {
            return row();
        }
        let target = info.map_or_else(|| self.draft_target(), Target::Active);
        let acp = target.acp_modes().is_some();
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
                .child(
                    self.model_picker(target, model, cx)
                        .request_open(requested == Some(models::Picker::Model)),
                )
                .when(!efforts.is_empty(), |row| {
                    row.child(
                        picker(
                            "composer-effort",
                            effort,
                            tt("composer.effort.label"),
                            efforts,
                            self.busy(),
                        )
                        .request_open(requested == Some(models::Picker::Effort)),
                    )
                })
                .when(!acp || !modes.is_empty(), |row| {
                    row.child(picker(
                        "composer-mode",
                        mode,
                        if acp {
                            tt("composer.mode.agent")
                        } else {
                            tt("composer.mode.permission")
                        },
                        modes,
                        self.busy() || acp && info.is_some_and(|info| info.remote),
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
    fn effort_fits_supported_levels_without_overriding_an_existing_choice() {
        let profile = InitializeResponse {
            default_model: "m".into(),
            models: vec![ModelInfo {
                id: "m".into(),
                efforts: vec![Effort::Medium.into(), Effort::High.into()],
                default_effort: Effort::Max.into(),
                ..Default::default()
            }],
            ..Default::default()
        };
        let draft = CreateSessionRequest::default();
        assert_eq!(
            Target::Draft(&draft, None).effort(Some(&profile)),
            Some(Effort::Medium)
        );
        assert_eq!(draft.effort(), Effort::Unspecified);
        let info = SessionInfo {
            model: "m".into(),
            effort: "max".into(),
            ..Default::default()
        };
        assert_eq!(
            Target::Active(&info).effort(Some(&profile)),
            Some(Effort::High)
        );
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
                Target::Draft(&CreateSessionRequest::default(), None)
            ),
            (
                "Selected",
                tt("models.effort.high"),
                tt("permissions.action.ask")
            )
        );
        let info = SessionInfo {
            model: "m".into(),
            effort: "low".into(),
            permission_mode: PermissionMode::Plan as i32,
            ..Default::default()
        };
        assert_eq!(
            labels(Some(&profile), Target::Active(&info)),
            ("Selected", tt("models.effort.low"), tt("common.label.plan"))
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
