use super::Extensions;
use gpui::{Context, SharedString};
use harness_locales::{format_tt, tt};
use harness_ui::{Menu, Theme, menu_item, pane};
use harness_wire::harness::agent::v1::{
    InstallExternalSkillRequest, InstallPluginRequest, SetPluginApprovalRequest,
    SetPluginEnabledRequest,
};

#[derive(Clone)]
pub(super) enum Change {
    InstallSkill(InstallExternalSkillRequest),
    InstallPlugin(InstallPluginRequest),
    Toggle(SetPluginEnabledRequest),
    Approval(SetPluginApprovalRequest),
}

impl Change {
    fn label(&self) -> &'static str {
        match self {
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
            menu_item(action.label())
                .confirm(format_tt("extensions.connectors.confirmUpdate", &[&name]))
                .on_click(cx.listener(move |this, _, _, cx| {
                    if this.selected == selected && !this.save.loading() {
                        this.apply_change(action.clone(), cx);
                    }
                }))
        }))
    }

    fn apply_change(&mut self, action: Change, cx: &mut Context<Self>) {
        let service = self.ctx.service.clone();
        self.mutate(
            async move {
                match action {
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
