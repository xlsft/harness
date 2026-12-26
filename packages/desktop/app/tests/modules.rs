#[path = "test/fixtures/modules.rs"]
mod fixtures;

use harness_desktop::{MODULES, tools};
use harness_session::{Apply, Session};
use harness_workspace::{Card, Command, Context, Registry};

const GENERIC: &str = "workspace.generic";

fn replay(registry: &Registry) -> Vec<Card> {
    let mut session = Session::new("s1");
    for frame in fixtures::trace() {
        assert_eq!(session.apply(frame), Apply::Applied);
    }

    let context = Context {
        interruptible: session.turn_running(),
        can_open_file: true,
        ..Default::default()
    };
    let cards: Vec<_> = session
        .tools()
        .map(|call| registry.present(call, context))
        .collect();
    assert_eq!(cards.len(), 6);
    assert!(cards.iter().all(|card| !card.title.is_empty()));
    assert_eq!(
        cards[0].actions.contains(&Command::OpenFile),
        cards[0].id == "files.read"
    );
    assert_eq!(cards[4].body.as_deref(), Some("scan complete"));

    let timeline: Vec<_> = session
        .tools()
        .map(|call| {
            let start = call.started.unwrap();
            (
                start.tool_use_id.as_str(),
                call.finished.map(|end| end.tool_use_id.as_str()),
            )
        })
        .collect();
    assert_eq!(
        timeline,
        [
            ("t1", Some("t1")),
            ("t2", Some("t2")),
            ("t3", Some("t3")),
            ("t4", Some("t4")),
            ("t5", Some("t5")),
            ("t6", None)
        ]
    );
    assert!(session.turn_running());
    let requests: Vec<_> = session
        .pending_permissions()
        .map(|request| (request.request_id.as_str(), request.tool_use_id.as_str()))
        .collect();
    assert_eq!(requests, [("p1", "t6")]);
    assert!(!registry.allows(
        session.tool("t3").unwrap(),
        context,
        Command::BackgroundToolCall
    ));
    cards
}

#[test]
fn the_application_installs_only_enabled_presentations() {
    let cards = replay(&tools().unwrap());
    let expected = [
        (cfg!(feature = "read"), "files.read"),
        (cfg!(feature = "edit"), "files.edit"),
        (cfg!(feature = "bash"), "shell.bash"),
        (cfg!(feature = "grep"), "files.grep"),
        (false, GENERIC),
        (cfg!(feature = "mcp"), "mcp.tool"),
    ];
    for (card, (enabled, id)) in cards.iter().zip(expected) {
        assert_eq!(card.id, if enabled { id } else { GENERIC });
    }
}

#[test]
fn removing_modules_changes_only_their_own_cards() {
    let installed = replay(&tools().unwrap());
    let generic = replay(&Registry::default());
    // Keep the matrix bounded as unrelated desktop modules are added.
    let modules: Vec<_> = MODULES
        .iter()
        .copied()
        .filter(|module| {
            module
                .iter()
                .any(|tool| installed.iter().any(|card| card.id == tool.id))
        })
        .collect();

    for mask in 0..(1 << modules.len()) {
        let selected: Vec<_> = modules
            .iter()
            .copied()
            .enumerate()
            .filter_map(|(index, module)| (mask & (1 << index) != 0).then_some(module))
            .collect();
        let cards = replay(&Registry::new(&selected).unwrap());
        for (index, card) in cards.iter().enumerate() {
            let enabled = selected
                .iter()
                .any(|module| module.iter().any(|tool| tool.id == installed[index].id));
            let expected = if enabled {
                &installed[index]
            } else {
                &generic[index]
            };
            assert_eq!(card, expected, "selection {mask:b}, card {index}");
        }
    }
}

#[test]
fn each_module_works_alone_with_the_shared_icon_catalog() {
    use gpui::AssetSource;
    use harness_ui::Icons;
    use harness_wire::harness::agent::v1::ToolCallStarted;
    use harness_workspace::{Matcher, ToolCall};

    for module in MODULES {
        assert!(!module.is_empty());
        let registry = Registry::new(&[module]).unwrap();
        for tool in *module {
            let name = match tool.matches {
                Matcher::Exact(name) | Matcher::Hidden(name) => name.to_owned(),
                Matcher::Prefix(prefix) => format!("{prefix}example__inspect"),
            };
            let started = ToolCallStarted {
                name,
                input_json: "{}".into(),
                ..Default::default()
            };
            let call = ToolCall {
                started: Some(&started),
                ..Default::default()
            };
            let card = registry.present(call, Context::default());
            assert_eq!(card.id, tool.id);
            let path = format!("icons/{}.svg", card.icon.name());
            assert!(
                Icons.load(&path).unwrap().is_some(),
                "{} uses {path}",
                tool.id
            );
            assert_eq!(
                Registry::default().present(call, Context::default()).id,
                GENERIC
            );
        }
    }
}
