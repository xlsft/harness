use harness_wire::harness::agent::v1::{ListSlashCommandsResponse, SlashCommand};

pub fn catalog() -> ListSlashCommandsResponse {
    ListSlashCommandsResponse {
        commands: ["model", "move"]
            .into_iter()
            .map(|name| SlashCommand {
                name: name.into(),
                enabled: true,
                user_invocable: true,
                ..Default::default()
            })
            .collect(),
        ..Default::default()
    }
}
