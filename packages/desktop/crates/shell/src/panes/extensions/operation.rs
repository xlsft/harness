use super::Extensions;
use gpui::{Context, SharedString};
use harness_locales::{format_tt, tt};
use harness_ui::{Menu, Theme, menu_item, pane};
use harness_wire::harness::agent::v1::{
    AddPluginMarketplaceRequest, CreateSkillRequest, InstallExternalSkillRequest,
    InstallPluginRequest, RemoveExternalSkillRequest, RemovePluginMarketplaceRequest,
    RemovePluginRequest, RemoveSkillRequest, SetExternalSkillApprovalRequest,
    SetPluginApprovalRequest, SetPluginEnabledRequest, SetPluginPinnedRequest, SkillSwitch,
    UpdatePluginMarketplaceRequest, UpdatePluginRequest, UpdateUserPreferencesRequest,
};

#[derive(Clone)]
pub(super) enum Change {
    Create(CreateSkillRequest),
    Switch(SkillSwitch),
    ApproveExternal(SetExternalSkillApprovalRequest),
    RemoveExternal(RemoveExternalSkillRequest),
    RemoveSkill(RemoveSkillRequest),
    RemovePlugin(RemovePluginRequest),
    Pin(SetPluginPinnedRequest),
    Update(UpdatePluginRequest),
    AddMarketplace(AddPluginMarketplaceRequest),
    UpdateMarketplace(UpdatePluginMarketplaceRequest),
    RemoveMarketplace(RemovePluginMarketplaceRequest),

    InstallSkill(InstallExternalSkillRequest),
    InstallPlugin(InstallPluginRequest),
    Toggle(SetPluginEnabledRequest),
    Approval(SetPluginApprovalRequest),
}

impl Change {
    fn label(&self) -> &'static str {
        match self {
            Self::Create(_) => tt("extensions.skills.create"),
            Self::AddMarketplace(_) => tt("common.action.add"),
            Self::Update(_) | Self::UpdateMarketplace(_) => tt("extensions.plugins.update"),
            Self::Pin(request) if request.pinned => tt("session.history.pin"),
            Self::Pin(_) => tt("session.history.unpin"),
            Self::RemoveSkill(_)
            | Self::RemoveExternal(_)
            | Self::RemovePlugin(_)
            | Self::RemoveMarketplace(_) => tt("common.action.remove"),
            Self::ApproveExternal(request) if request.approved => {
                tt("extensions.plugins.approveDevice")
            }
            Self::ApproveExternal(_) => tt("extensions.connectors.revokeTrust"),
            Self::Switch(request) if request.enabled => tt("common.action.enable"),
            Self::Switch(_) => tt("common.action.disable"),
            Self::InstallSkill(_) | Self::InstallPlugin(_) => tt("extensions.catalog.install"),
            Self::Toggle(request) if request.enabled => tt("common.action.enable"),
            Self::Toggle(_) => tt("common.action.disable"),
            Self::Approval(request) if request.approved => tt("extensions.plugins.approveDevice"),
            Self::Approval(_) => tt("extensions.connectors.revokeTrust"),
        }
    }
}

impl Extensions {
    pub(super) fn operations(
        &self,
        name: &str,
        actions: Vec<Change>,
        theme: Theme,
        cx: &Context<Self>,
    ) -> Menu {
        let selected = self.selected.clone();
        let tab = self.tab;
        let label = match actions.as_slice() {
            [only] => only.label(),
            _ => tt("common.action.menu"),
        };
        pane::select_menu(
            SharedString::from(format!("extension-actions-{name}")),
            label,
            theme,
        )
        .disabled(self.save.loading() || actions.is_empty())
        .items(actions.into_iter().map(|action| {
            let selected = selected.clone();
            let item = menu_item(action.label());
            let item = match &action {
                Change::RemoveSkill(_) | Change::RemoveExternal(_) => item
                    .danger()
                    .confirm(format_tt("extensions.skills.remove", &[&name])),
                Change::RemovePlugin(request) => item
                    .danger()
                    .confirm(format_tt("extensions.plugins.remove", &[&request.id])),
                Change::RemoveMarketplace(_) => item
                    .danger()
                    .confirm(format_tt("extensions.plugins.removeMarket", &[&name])),
                _ => item.confirm(format_tt("extensions.connectors.confirmUpdate", &[&name])),
            };
            item.on_click(cx.listener(move |this, _, _, cx| {
                if this.tab == tab
                    && this.selected == selected
                    && !this.save.loading()
                    && !this.listing.loading()
                {
                    this.apply_change(action.clone(), cx);
                }
            }))
        }))
    }

    pub(super) fn apply_change(&mut self, action: Change, cx: &mut Context<Self>) {
        let service = self.ctx.service.clone();
        self.mutate(
            async move {
                match action {
                    Change::Create(request) => service.create_skill(request).await.map(drop),
                    Change::Switch(switch) => service
                        .update_user_preferences(UpdateUserPreferencesRequest {
                            skill_switch: Some(switch),
                            ..Default::default()
                        })
                        .await
                        .map(drop),
                    Change::ApproveExternal(request) => {
                        service.set_external_skill_approval(request).await.map(drop)
                    }
                    Change::RemoveExternal(request) => {
                        service.remove_external_skill(request).await.map(drop)
                    }
                    Change::RemoveSkill(request) => service.remove_skill(request).await.map(drop),
                    Change::RemovePlugin(request) => service.remove_plugin(request).await.map(drop),
                    Change::Pin(request) => service.set_plugin_pinned(request).await.map(drop),
                    Change::Update(request) => service.update_plugin(request).await.map(drop),
                    Change::AddMarketplace(request) => {
                        service.add_plugin_marketplace(request).await.map(drop)
                    }
                    Change::UpdateMarketplace(request) => {
                        service.update_plugin_marketplace(request).await.map(drop)
                    }
                    Change::RemoveMarketplace(request) => {
                        service.remove_plugin_marketplace(request).await.map(drop)
                    }

                    Change::InstallSkill(request) => {
                        service.install_external_skill(request).await.map(drop)
                    }
                    Change::InstallPlugin(request) => {
                        service.install_plugin(request).await.map(drop)
                    }
                    Change::Toggle(request) => service.set_plugin_enabled(request).await.map(drop),
                    Change::Approval(request) => {
                        service.set_plugin_approval(request).await.map(drop)
                    }
                }
            },
            cx,
        );
    }
}
