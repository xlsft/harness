use super::super::search::matches;
use harness_wire::harness::agent::v1::{ExtensionConnector, ExtensionPlugin, ExtensionSkill};

pub(super) fn skill_matches(query: &str, skill: &ExtensionSkill, group: &str) -> bool {
    let mut fields = vec![group, &skill.folder, &skill.plugin_id];
    if let Some(command) = &skill.command {
        fields.extend([
            command.name.as_str(),
            &command.description,
            &command.source,
            &command.path,
        ]);
    }
    if let Some(item) = &skill.external {
        fields.extend([item.name.as_str(), &item.source, &item.description]);
    }
    matches(query, &fields)
}

pub(super) fn plugin_matches(query: &str, row: &ExtensionPlugin, group: &str) -> bool {
    let Some(plugin) = &row.plugin else {
        return false;
    };
    let mut fields = vec![
        group,
        plugin.id.as_str(),
        &plugin.name,
        &plugin.display_name,
        &plugin.description,
        &plugin.marketplace,
        &row.publisher,
        &row.category,
    ];
    fields.extend(row.tags.iter().map(String::as_str));
    matches(query, &fields)
}

pub(super) fn connector_matches(query: &str, row: &ExtensionConnector) -> bool {
    let mut fields = vec![
        row.name.as_str(),
        &row.endpoint,
        &row.transport,
        &row.status_detail,
    ];
    fields.extend(
        row.providers
            .iter()
            .map(|provider| provider.plugin_name.as_str()),
    );
    fields.extend(row.badges.iter().map(String::as_str));
    matches(query, &fields)
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_wire::harness::agent::v1::{ConnectorProvider, InstalledExternalSkill, Plugin};
    #[test]
    fn pending_skills_and_plugin_provided_connectors_are_searchable_by_origin() {
        let skill = ExtensionSkill {
            external: Some(InstalledExternalSkill {
                name: "review".into(),
                source: "Workspace".into(),
                ..Default::default()
            }),
            ..Default::default()
        };
        assert!(skill_matches("workspace review", &skill, ""));
        let connector = ExtensionConnector {
            name: "Calendar".into(),
            providers: vec![ConnectorProvider {
                plugin_name: "Time".into(),
                ..Default::default()
            }],
            ..Default::default()
        };
        assert!(connector_matches("time calendar", &connector));
        let plugin = ExtensionPlugin {
            plugin: Some(Plugin {
                name: "Timesheets".into(),
                ..Default::default()
            }),
            tags: vec!["Calendar".into()],
            ..Default::default()
        };
        assert!(plugin_matches("time calendar", &plugin, ""));
        assert!(!plugin_matches("time timer", &plugin, ""));
    }
}
