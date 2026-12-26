use harness_shell::Update;
use harness_wire::harness::{
    agent::v1::{InitializeResponse, ModelInfo, PermissionMode, RecentFolder},
    llm::v1::Effort,
};

pub fn connected() -> [Update; 3] {
    let folders = ["alpha", "beta", "gamma"]
        .into_iter()
        .map(|name| RecentFolder {
            name: name.into(),
            path: format!("/projects/{name}"),
            git_branch: "main".into(),
            exists: true,
            ..Default::default()
        })
        .collect();
    let models: Vec<_> = [("local", "Local"), ("other", "Second model")]
        .into_iter()
        .map(|(id, name)| ModelInfo {
            id: id.into(),
            display_name: name.into(),
            efforts: vec![Effort::Low.into(), Effort::High.into()],
            default_effort: Effort::Low.into(),
            ..Default::default()
        })
        .collect();
    [
        Update::Profile(Box::new(InitializeResponse {
            user_email: "test@example.com".into(),
            default_model: "local".into(),
            model_ids: models.iter().map(|model| model.id.clone()).collect(),
            models,
            permission_modes: vec![PermissionMode::Default.into(), PermissionMode::Plan.into()],
            disabled_permission_modes: vec![
                PermissionMode::AcceptEdits.into(),
                PermissionMode::Auto.into(),
                PermissionMode::BypassPermissions.into(),
            ],
            server_version: "1.0.0".into(),
            ..Default::default()
        })),
        Update::Folders(folders),
        Update::Connected(Default::default()),
    ]
}
