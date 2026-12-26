use harness_locales::{format_tt, tt};
use harness_wire::harness::agent::v1::SlashCommand;

/// Describe origin, availability and restrictions for a command in this session context.
pub fn details(command: &SlashCommand, has_session: bool) -> String {
    let mut details = vec![super::source(&command.source).to_owned()];
    let kind = super::kind(command);
    if !kind.eq_ignore_ascii_case(&details[0]) {
        details.push(kind.to_owned());
    }
    if !command.enabled {
        details.push(tt("common.status.disabled").into());
    } else if super::eligible(command, has_session) {
        details.push(tt("tools.catalog.status.available").into());
    } else if command.shadowed_by.is_empty() && !command.model_invocable {
        details.push(tt("common.status.unavailable").into());
    }
    if command.listed {
        details.push(tt("tools.catalog.status.listed").into());
    }
    details.extend([command.argument_hint.clone(), command.description.clone()]);
    details.extend(super::facts(command));
    details.extend(command.problems.iter().cloned());
    if !command.skipped_fields.is_empty() {
        details.push(format_tt(
            "tools.catalog.skippedFields",
            &[&command.skipped_fields.join(", ")],
        ));
    }
    details.retain(|part| !part.is_empty());
    details.join(" · ")
}

#[cfg(test)]
mod tests {
    use harness_wire::harness::agent::v1::{SlashCommand, SlashCommandKind};
    #[test]
    fn shadowed_or_disabled_commands_are_not_presented_as_available() {
        let mut command = SlashCommand {
            name: "build".into(),
            source: "project".into(),
            kind: SlashCommandKind::Skill.into(),
            enabled: true,
            user_invocable: true,
            model_invocable: true,
            ..Default::default()
        };
        assert!(super::details(&command, true).contains("Available"));
        command.needs_session = true;
        assert!(!super::details(&command, false).contains("Available"));
        command.shadowed_by = "personal".into();
        assert!(!super::details(&command, true).contains("Available"));
        command.shadowed_by.clear();
        command.enabled = false;
        command.problems = vec!["Unknown field".into()];
        let details = super::details(&command, true);
        assert!(details.contains("Disabled"));
        assert!(details.contains("Unknown field"));
        assert!(!details.contains("Available"));
    }
}
