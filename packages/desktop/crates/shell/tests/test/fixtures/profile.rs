use harness_shell::Update;
use harness_wire::harness::agent::v1::{InitializeResponse, RecentFolder};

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
    [
        Update::Profile(Box::new(InitializeResponse {
            user_email: "test@example.com".into(),
            default_model: "local".into(),
            server_version: "1.0.0".into(),
            ..Default::default()
        })),
        Update::Folders(folders),
        Update::Connected(Default::default()),
    ]
}
