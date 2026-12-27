use super::operation::Change;
use harness_wire::harness::agent::v1::{
    ExtensionMarketplace, ExtensionSkill, InstallPluginRequest, Plugin, PluginStatus,
    RemoveExternalSkillRequest, RemovePluginMarketplaceRequest, RemovePluginRequest,
    RemoveSkillRequest, SetExternalSkillApprovalRequest, SetPluginApprovalRequest,
    SetPluginEnabledRequest, SetPluginPinnedRequest, SkillSwitch, UpdatePluginMarketplaceRequest,
    UpdatePluginRequest,
};

pub(super) fn skill_actions(skill: &ExtensionSkill, cwd: &str) -> Vec<Change> {
    let mut actions = Vec::new();
    if let Some(command) = &skill.command {
        if command.switchable && !skill.blocked_by_policy && command.shadowed_by.is_empty() {
            actions.push(Change::Switch(SkillSwitch {
                name: command.name.clone(),
                enabled: !command.enabled,
            }));
        }
        if skill.can_remove && skill.external.is_none() {
            actions.push(Change::RemoveSkill(RemoveSkillRequest {
                name: command.name.clone(),
                path: command.path.clone(),
                cwd: cwd.to_owned(),
            }));
        }
    }
    if let Some(external) = &skill.external {
        if external.approved
            || (!external.changed_on_disk
                && !external.content_hash.is_empty()
                && !skill.blocked_by_policy)
        {
            actions.push(Change::ApproveExternal(SetExternalSkillApprovalRequest {
                name: external.name.clone(),
                approved: !external.approved,
                content_hash: if external.approved {
                    String::new()
                } else {
                    external.content_hash.clone()
                },
            }));
        }
        actions.push(Change::RemoveExternal(RemoveExternalSkillRequest {
            name: external.name.clone(),
        }));
    }
    actions
}

pub(super) fn marketplace_actions(market: &ExtensionMarketplace) -> Vec<Change> {
    if market.builtin {
        return Vec::new();
    }
    let mut changes = vec![Change::UpdateMarketplace(UpdatePluginMarketplaceRequest {
        name: market.name.clone(),
    })];
    if !market.managed {
        changes.push(Change::RemoveMarketplace(RemovePluginMarketplaceRequest {
            name: market.name.clone(),
        }));
    }
    changes
}

pub(super) fn plugin_actions(plugin: &Plugin, cwd: &str) -> Vec<Change> {
    match plugin.status() {
        PluginStatus::NotInstalled => {
            return vec![Change::InstallPlugin(InstallPluginRequest {
                spec: plugin.id.clone(),
                cwd: cwd.to_owned(),
            })];
        }
        PluginStatus::BlockedByPolicy | PluginStatus::Unspecified => return Vec::new(),
        _ => {}
    }
    let mut actions = Vec::new();
    if let Some(request) = approval(plugin) {
        actions.push(Change::Approval(request));
    }
    if !plugin.managed {
        actions.push(Change::Toggle(SetPluginEnabledRequest {
            id: plugin.id.clone(),
            enabled: !plugin.enabled,
        }));
    }
    actions.push(Change::Update(UpdatePluginRequest {
        id: plugin.id.clone(),
        cwd: cwd.to_owned(),
    }));
    actions.push(Change::Pin(SetPluginPinnedRequest {
        id: plugin.id.clone(),
        pinned: !plugin.pinned,
    }));
    if !plugin.managed {
        actions.push(Change::RemovePlugin(RemovePluginRequest {
            id: plugin.id.clone(),
            keep_data: false,
        }));
    }
    actions
}
fn approval(plugin: &Plugin) -> Option<SetPluginApprovalRequest> {
    if !plugin.approved
        && (plugin.contents.is_none()
            || plugin.content_hash.is_empty()
            || matches!(
                plugin.status(),
                PluginStatus::Broken | PluginStatus::ChangedOnDisk
            ))
    {
        return None;
    }
    Some(SetPluginApprovalRequest {
        id: plugin.id.clone(),
        approved: !plugin.approved,
        content_hash: if plugin.approved {
            String::new()
        } else {
            plugin.content_hash.clone()
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_wire::harness::agent::v1::{InstalledExternalSkill, PluginContents, SlashCommand};

    #[test]
    fn policy_and_shadowing_prevent_switching_but_preserve_local_file_removal() {
        let mut skill = ExtensionSkill {
            command: Some(SlashCommand {
                name: "example".into(),
                path: "skills/example".into(),
                switchable: true,
                ..Default::default()
            }),
            can_remove: true,
            ..Default::default()
        };
        assert!(
            matches!(skill_actions(&skill,"/repo").as_slice(),[Change::Switch(_),Change::RemoveSkill(request)] if request.cwd=="/repo" && request.path=="skills/example")
        );
        skill.blocked_by_policy = true;
        assert!(matches!(
            skill_actions(&skill, "/repo").as_slice(),
            [Change::RemoveSkill(_)]
        ));
        skill.blocked_by_policy = false;
        skill.command.as_mut().unwrap().shadowed_by = "personal".into();
        assert!(matches!(
            skill_actions(&skill, "/repo").as_slice(),
            [Change::RemoveSkill(_)]
        ));
    }

    #[test]
    fn external_approval_is_bound_to_disk_content_and_refuses_changed_files() {
        let mut skill = ExtensionSkill {
            external: Some(InstalledExternalSkill {
                name: "test".into(),
                content_hash: "disk".into(),
                pinned_hash: "source".into(),
                ..Default::default()
            }),
            ..Default::default()
        };
        assert!(
            matches!(skill_actions(&skill,"").as_slice(),[Change::ApproveExternal(request),Change::RemoveExternal(_)] if request.content_hash=="disk" && request.approved)
        );
        skill.external.as_mut().unwrap().changed_on_disk = true;
        assert!(matches!(
            skill_actions(&skill, "").as_slice(),
            [Change::RemoveExternal(_)]
        ));
        skill.external.as_mut().unwrap().approved = true;
        assert!(
            matches!(skill_actions(&skill,"").as_slice(),[Change::ApproveExternal(request),Change::RemoveExternal(_)] if request.content_hash.is_empty() && !request.approved)
        );
    }

    #[test]
    fn managed_sources_do_not_offer_removal_or_plugin_disablement() {
        let plugin = Plugin {
            managed: true,
            status: PluginStatus::NeedsApproval as i32,
            ..Default::default()
        };
        assert!(
            !plugin_actions(&plugin, "")
                .iter()
                .any(|change| matches!(change, Change::Toggle(_) | Change::RemovePlugin(_)))
        );
        let market = ExtensionMarketplace {
            managed: true,
            ..Default::default()
        };
        assert!(matches!(
            marketplace_actions(&market).as_slice(),
            [Change::UpdateMarketplace(_)]
        ));
        assert!(
            marketplace_actions(&ExtensionMarketplace {
                builtin: true,
                ..market
            })
            .is_empty()
        );
    }

    #[test]
    fn approval_requires_reviewable_content_and_binds_the_hash_shown() {
        let mut plugin = Plugin {
            id: "test@catalog".into(),
            status: PluginStatus::NeedsApproval as i32,
            ..Default::default()
        };
        assert!(approval(&plugin).is_none());
        plugin.content_hash = "shown".into();
        assert!(approval(&plugin).is_none());
        plugin.contents = Some(PluginContents::default());
        assert_eq!(approval(&plugin).unwrap().content_hash, "shown");
        plugin.status = PluginStatus::ChangedOnDisk as i32;
        assert!(approval(&plugin).is_none());
        plugin.approved = true;
        let request = approval(&plugin).unwrap();
        assert!(!request.approved);
        assert!(request.content_hash.is_empty());
    }
}
