use super::*;

#[test]
fn remote_and_private_sessions_never_supply_local_project_paths() {
    let mut info = SessionInfo {
        cwd: "/repo".into(),
        ..Default::default()
    };
    assert_eq!(project_folder(&info), "/repo");
    info.remote = true;
    assert_eq!(project_folder(&info), "");
    info.remote = false;
    info.no_folder = true;
    assert_eq!(project_folder(&info), "");
}

#[test]
fn extension_shortcuts_open_the_requested_tab() {
    for (section, tab) in [
        ("skills", super::Tab::Skills),
        ("plugins", super::Tab::Plugins),
        ("connectors", super::Tab::Connectors),
    ] {
        assert!(super::Tab::from_section(Some(section)) == tab);
    }
    assert!(super::Tab::from_section(None) == super::Tab::Connectors);
}
