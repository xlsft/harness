//! Each edit starts from the current wire profile, including unrecognized app IDs.
use super::{Action, Computer};
use gpui::{Context, Div, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{Menu, Theme, button, column, menu_item, pane, row};
use harness_wire::harness::agent::v1::{
    ComputerAccessTier, ComputerUseAppTier, ComputerUseProfile, ComputerUseStatus,
    SetComputerUseProfileRequest,
};
use std::collections::{HashMap, HashSet};

fn tier_label(tier: ComputerAccessTier) -> &'static str {
    match tier {
        ComputerAccessTier::Read => tt("settings.computer.tier.read"),
        ComputerAccessTier::Click => tt("settings.computer.tier.click"),
        ComputerAccessTier::Full => tt("settings.computer.tier.full"),
        ComputerAccessTier::Blocked | ComputerAccessTier::Unspecified => {
            tt("settings.computer.tier.blocked")
        }
    }
}

fn set_app(
    profile: &mut ComputerUseProfile,
    id: &str,
    name: &str,
    tier: Option<ComputerAccessTier>,
) {
    profile.app_tiers.retain(|app| app.app_id != id);
    if let Some(tier) = tier {
        profile.app_tiers.push(ComputerUseAppTier {
            app_id: id.into(),
            app_name: name.into(),
            tier: tier.into(),
        });
    }
}

fn custom_request(
    profile: &ComputerUseProfile,
    edit: impl FnOnce(&mut ComputerUseProfile),
) -> SetComputerUseProfileRequest {
    let mut draft = profile.clone();
    edit(&mut draft);
    SetComputerUseProfileRequest {
        active_profile_id: profile.id.clone(),
        custom: Some(draft),
    }
}

impl Computer {
    pub(super) fn custom(&self) -> Option<&ComputerUseProfile> {
        let status = self.status.data()?;
        if status.active_profile_id != "custom" {
            return None;
        }
        status
            .profiles
            .iter()
            .find(|profile| profile.id == status.active_profile_id)
    }

    fn edit(&mut self, cx: &mut Context<Self>, edit: impl FnOnce(&mut ComputerUseProfile)) {
        if let Some(current) = self.custom() {
            self.request(Action::Profile(custom_request(current, edit)), cx);
        }
    }

    fn tiers(
        &self,
        index: usize,
        current: ComputerAccessTier,
        theme: Theme,
        cx: &Context<Self>,
        apply: impl Fn(&mut ComputerUseProfile, ComputerAccessTier) + Clone + 'static,
    ) -> Menu {
        use ComputerAccessTier::{Blocked, Click, Full, Read};
        pane::select_menu(("tier", index), tier_label(current), theme)
            .disabled(self.status.loading())
            .items([Blocked, Read, Click, Full].into_iter().map(|tier| {
                let apply = apply.clone();
                menu_item(tier_label(tier))
                    .selected(tier == current)
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.edit(cx, |profile| apply(profile, tier))
                    }))
            }))
    }

    pub(super) fn custom_options(
        &self,
        status: &ComputerUseStatus,
        profile: &ComputerUseProfile,
        theme: Theme,
        cx: &Context<Self>,
    ) -> Div {
        let mut body = column()
            .flex_none()
            .gap(px(8.))
            .child(pane::section(tt("settings.computer.category.title"), theme))
            .child(tt("settings.computer.category.description"));
        let categories: [(_, _, fn(&mut ComputerUseProfile, ComputerAccessTier)); 3] = [
            (
                tt("settings.computer.category.browsers"),
                profile.browsers(),
                ComputerUseProfile::set_browsers,
            ),
            (
                tt("settings.computer.category.terminals"),
                profile.terminals(),
                ComputerUseProfile::set_terminals,
            ),
            (
                tt("settings.computer.category.other"),
                profile.other(),
                ComputerUseProfile::set_other,
            ),
        ];
        for (index, (label, tier, set)) in categories.into_iter().enumerate() {
            body = body.child(pane::setting(
                label,
                self.tiers(index, tier, theme, cx, set),
                theme,
            ));
        }
        body = body
            .child(pane::section(tt("settings.computer.apps.title"), theme))
            .child(tt("settings.computer.apps.description"))
            .child(self.overrides(profile, categories.len(), theme, cx))
            .child(pane::section(tt("settings.computer.blocks.title"), theme))
            .child(tt("settings.computer.blocks.description"));
        let busy = self.status.loading();
        for (index, entry) in status.block_entries.iter().enumerate() {
            let id = entry.id.clone();
            let lifted = profile.lifted_blocks.contains(&id);
            let control = pane::switch(("block", index), entry.label.clone(), lifted, theme)
                .disabled(busy)
                .on_click(cx.listener(move |this, _, _, cx| {
                    this.edit(cx, |profile| {
                        profile.lifted_blocks.retain(|item| item != &id);
                        if !lifted {
                            profile.lifted_blocks.push(id.clone());
                        }
                    })
                }));
            body = body
                .child(pane::setting(entry.label.clone(), control, theme))
                .child(div().text_color(theme.warn).child(entry.warning.clone()));
        }
        body = body
            .child(pane::section(tt("settings.computer.rules.title"), theme))
            .child(tt("settings.computer.rules.description"));
        let rules: [(_, _, _, fn(&mut ComputerUseProfile, bool)); 4] = [
            (
                tt("settings.computer.rules.secure"),
                tt("settings.computer.rules.secureWarning"),
                profile.allow_secure_typing,
                |p, on| p.allow_secure_typing = on,
            ),
            (
                tt("settings.computer.rules.remote"),
                tt("settings.computer.rules.remoteWarning"),
                profile.allow_remote_origin,
                |p, on| p.allow_remote_origin = on,
            ),
            (
                tt("settings.computer.rules.shortcuts"),
                tt("settings.computer.rules.shortcutsWarning"),
                profile.allow_system_shortcuts,
                |p, on| p.allow_system_shortcuts = on,
            ),
            (
                tt("settings.computer.rules.settings"),
                tt("settings.computer.rules.settingsWarning"),
                profile.allow_settings_edit,
                |p, on| p.allow_settings_edit = on,
            ),
        ];
        for (index, (label, warning, checked, set)) in rules.into_iter().enumerate() {
            let control = pane::switch(("rule", index), label, checked, theme)
                .disabled(busy)
                .on_click(cx.listener(move |this, _, _, cx| {
                    this.edit(cx, |profile| set(profile, !checked))
                }));
            body = body
                .child(pane::setting(label, control, theme))
                .child(div().text_color(theme.warn).child(warning));
        }
        body
    }

    fn overrides(
        &self,
        profile: &ComputerUseProfile,
        start: usize,
        theme: Theme,
        cx: &Context<Self>,
    ) -> Div {
        let mut body = column().flex_none().gap(px(8.));
        let installed = self
            .apps
            .data()
            .map_or(&[][..], |list| list.apps.as_slice());
        let names: HashMap<_, _> = installed
            .iter()
            .filter(|app| !app.name.is_empty())
            .map(|app| (&app.id, &app.name))
            .collect();
        let mut taken = HashSet::new();
        for (index, app) in profile.app_tiers.iter().enumerate() {
            taken.insert(&app.app_id);
            let id = app.app_id.clone();
            let fallback = if app.app_name.is_empty() {
                &id
            } else {
                &app.app_name
            };
            let name = names.get(&id).copied().unwrap_or(fallback).clone();
            let label = name.clone();
            let menu = self.tiers(
                index + start,
                app.tier(),
                theme,
                cx,
                move |profile, tier| set_app(profile, &id, &name, Some(tier)),
            );
            let id = app.app_id.clone();
            let remove = button(("remove-app", index), tt("common.action.remove"), theme)
                .disabled(self.status.loading())
                .on_click(cx.listener(move |this, _, _, cx| {
                    this.edit(cx, |profile| set_app(profile, &id, "", None))
                }));
            body = body
                .child(pane::setting(
                    label,
                    row().gap(px(8.)).child(menu).child(remove),
                    theme,
                ))
                .child(app.app_id.clone());
        }
        let available = installed.iter().filter(|app| !taken.contains(&app.id));
        let add = pane::select_menu("add-app", tt("settings.computer.apps.add"), theme)
            .disabled(
                self.status.loading() || self.apps.loading() || available.clone().next().is_none(),
            )
            .items(available.map(|app| {
                let id = app.id.clone();
                let name = if app.name.is_empty() {
                    id.clone()
                } else {
                    app.name.clone()
                };
                menu_item(name.clone())
                    .description(tier_label(app.tier()))
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.edit(cx, |profile| {
                            set_app(profile, &id, &name, Some(ComputerAccessTier::Read))
                        })
                    }))
            }));
        body.child(add)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn editing_one_override_preserves_the_wire_profile_and_its_other_rules() {
        let mut profile = ComputerUseProfile {
            id: "custom".into(),
            lifted_blocks: vec!["mail".into()],
            allow_secure_typing: true,
            other: 99,
            ..Default::default()
        };
        set_app(&mut profile, "old", "Old", Some(ComputerAccessTier::Read));
        let before = profile.clone();
        let request = custom_request(&profile, |p| {
            set_app(p, "old", "New", Some(ComputerAccessTier::Click))
        });
        assert_eq!(before, profile);
        assert_eq!(request.active_profile_id, "custom");
        let mut draft = request.custom.unwrap();
        assert_eq!(draft.app_tiers.len(), 1);
        assert_eq!(draft.app_tiers[0].tier(), ComputerAccessTier::Click);
        set_app(&mut draft, "old", "", None);
        profile.app_tiers.clear();
        assert_eq!(draft, profile);
    }
}
