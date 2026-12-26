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

use harness_wire::harness::agent::v1::{
    ListMcpCommandsResponse, ListMcpResourcesResponse, McpCommand, McpResourceMention,
    SuggestFilesResponse,
};

pub fn prompts() -> ListMcpCommandsResponse {
    ListMcpCommandsResponse {
        commands: vec![McpCommand {
            command: "/mcp__notes__find".into(),
            ..Default::default()
        }],
    }
}

pub fn resources() -> ListMcpResourcesResponse {
    ListMcpResourcesResponse {
        resources: vec![McpResourceMention {
            mention: "@notes:file:///intro".into(),
            ..Default::default()
        }],
    }
}

pub fn files() -> SuggestFilesResponse {
    SuggestFilesResponse {
        paths: vec!["src/main.rs".into()],
    }
}
