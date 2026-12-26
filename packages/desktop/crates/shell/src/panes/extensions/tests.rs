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
