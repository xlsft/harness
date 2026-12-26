"""Check desktop composition and exercise its boundaries with offline Cargo workspaces."""
from graphlib import TopologicalSorter
from pathlib import Path
import re
import runpy
import tempfile
import unittest


checker = runpy.run_path(str(Path(__file__).with_name("check-architecture.py")))


class CompositionTests(unittest.TestCase):
    def test_every_feature_is_installed_by_default_and_independently_removable(self):
        root = Path(__file__).resolve().parents[1]
        packages = checker["workspace_packages"](root)
        app = packages[root / "app"]
        directories = {manifest.parent for manifest in root.glob("features/*/Cargo.toml")}
        self.assertTrue(directories, "no feature crates found")
        self.assertCountEqual(app["features"]["default"], [path.name for path in directories])
        modules = []
        for path in sorted(directories):
            self.assertIn(path, packages)
            deps = [
                dep for dep in app["dependencies"]
                if dep.get("path") == str(path) and dep["kind"] is None
            ]
            self.assertEqual(len(deps), 1, f"expected one app dependency on {path.name}")
            self.assertTrue(deps[0]["optional"], path.name)
            name = deps[0]["rename"] or deps[0]["name"]
            self.assertEqual(app["features"][path.name], [f"dep:{name}"], path.name)
            modules.append((path.name, name.replace("-", "_")))

        source = (root / "app/src/lib.rs").read_text(encoding="utf-8")
        # Keep cfg feature strings but ignore commented-out registrations.
        source = checker["RUST_LITERAL"].sub(lambda m: " " if m[0].startswith("/") else m[0], source)
        declaration = re.search(r"\bconst\s+MODULES\b[^=]*=\s*&\[(.*?)\]\s*;", source, re.S)
        self.assertIsNotNone(declaration, "missing app MODULES declaration")
        entry = re.compile(
            r'#\s*\[\s*cfg\s*\(\s*feature\s*=\s*"([^"]+)"\s*\)\s*\]\s*(\w+)\s*::\s*TOOLS\b'
        )
        self.assertCountEqual(entry.findall(declaration[1]), modules)
        self.assertFalse(entry.sub("", declaration[1]).replace(",", "").strip(), "ungated MODULES entry")


class ArchitectureTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name).resolve()

    def check(self, crates, sources=None):
        (self.root / "Cargo.toml").write_text(
            f'[workspace]\nresolver = "3"\nmembers = {list(crates)!r}\n'
        )
        for path, dependencies in crates.items():
            directory = self.root / path
            (directory / "src").mkdir(parents=True, exist_ok=True)
            (directory / "src/lib.rs").write_text((sources or {}).get(path, ""))
            (directory / "Cargo.toml").write_text(
                f'[package]\nname = "harness-{directory.name}"\nversion = "0.1.0"\n'
                f'edition = "2024"\n{dependencies}\n'
            )
        return checker["check"](self.root)

    def test_policy_cannot_admit_cycles(self):
        sorter = TopologicalSorter(checker["ALLOWED"])
        self.assertEqual(set(sorter.static_order()), set(checker["ALLOWED"]))

    def test_new_features_need_no_policy_change(self):
        self.assertEqual(self.check({
            "app": '[dependencies]\nharness-search = { path = "../features/search", optional = true }',
            "features/search": '[dependencies]\nharness-workspace = { path = "../../crates/workspace" }',
            "crates/workspace": '[dependencies]\nharness-session = { path = "../session" }',
            "crates/session": '[dev-dependencies]\ngpui = "0.2"',
        }), [])

    def test_shell_and_runtime_share_actions_without_importing_each_other(self):
        self.assertEqual(self.check({
            "crates/actions": "",
            "crates/locales": "",
            "crates/runtime": '[dependencies]\nharness-actions = { path = "../actions" }',
            "crates/shell": """
                [dependencies]
                harness-actions = { path = "../actions" }
                harness-locales = { path = "../locales" }
                harness-runtime = { path = "../runtime" }
            """,
        }), ["crates/shell/Cargo.toml cannot depend on harness-runtime"])

    def test_features_share_window_intents_with_shell_without_involving_ui(self):
        self.assertEqual(self.check({
            "crates/intents": '[dependencies]\ngpui = "0.2"',
            "crates/shell": '[dependencies]\nharness-intents = { path = "../intents" }',
            "features/todo": '[dependencies]\nharness-intents = { path = "../../crates/intents" }',
            "crates/ui": '[dependencies]\nharness-intents = { path = "../intents" }',
        }), ["crates/ui/Cargo.toml cannot depend on harness-intents"])

    def test_minimal_app_can_omit_every_feature(self):
        self.assertEqual(self.check({
            "app": '[dependencies]\nharness-search = { path = "../features/search" }',
            "features/search": "",
        }), ["app/Cargo.toml must declare harness-search as optional"])

    def test_panes_and_features_use_the_service_without_importing_transport(self):
        self.assertEqual(self.check({
            "crates/locales": "",
            "crates/transport": "",
            "crates/actions": """
                [dependencies]
                harness-locales = { path = "../locales" }
                harness-transport = { path = "../transport" }
            """,
            "crates/shell": """
                [dependencies]
                harness-actions = { path = "../actions" }
                harness-transport = { path = "../transport" }
            """,
            "features/tasks": """
                [dependencies]
                harness-actions = { path = "../../crates/actions" }
                harness-transport = { path = "../../crates/transport" }
            """,
        }), [
            "crates/actions/Cargo.toml cannot depend on harness-transport",
            "crates/shell/Cargo.toml cannot depend on harness-transport",
            "features/tasks/Cargo.toml cannot depend on harness-transport",
        ])

    def test_panes_can_use_shared_resources_and_markdown_but_not_each_other(self):
        panes = self.root / "crates/shell/src/panes"
        (panes / "tasks").mkdir(parents=True)
        (panes / "mod.rs").write_text("pub(super) use files::Viewer; fn open() {}")
        (panes / "resource.rs").write_text("pub struct Resource;")
        (panes / "files.rs").write_text("pub(super) fn open() {}")
        (panes / "tasks.rs").write_text(
            "use super::{PaneContext, resource::Resource, files::Viewer};\n"
            "use crate::{panes::{tasks::Row, files as sibling}};\n"
            "pub(super) fn open() {}\n"
        )
        (panes / "tasks/row.rs").write_text(
            "use super::files::Local; // use crate::panes::files;\n"
            "use super::super::files::Viewer;\n"
        )
        self.assertEqual(self.check({
            "crates/markdown": "",
            "crates/shell": '[dependencies]\nharness-markdown = { path = "../markdown" }',
        }), [
            "crates/shell/src/panes/tasks.rs:1 reach files through PaneContext",
            "crates/shell/src/panes/tasks.rs:2 reach files through PaneContext",
            "crates/shell/src/panes/tasks/row.rs:2 reach files through PaneContext",
        ])

    def test_shell_consumes_validated_links_without_owning_the_platform(self):
        self.assertEqual(self.check({
            "crates/links": "",
            "crates/platform": "",
            "crates/shell": """
                [dependencies]
                harness-links = { path = "../links" }
                harness-platform = { path = "../platform" }
            """,
        }), ["crates/shell/Cargo.toml cannot depend on harness-platform"])

    def test_shared_controls_and_icons_are_independent_of_tool_presentations(self):
        self.assertEqual(self.check({
            "crates/ui": """
                [dependencies]
                gpui = "0.2"
                harness-workspace = { path = "../workspace" }
                harness-read = { path = "../../features/read" }
            """,
            "crates/workspace": '[dependencies]\ngpui = "0.2"',
            "crates/markdown": '[dependencies]\nharness-ui = { path = "../ui" }',
            "crates/transcript": """
                [dependencies]
                harness-ui = { path = "../ui" }
                harness-markdown = { path = "../markdown" }
                harness-workspace = { path = "../workspace" }
            """,
            "crates/shell": """
                [dependencies]
                harness-ui = { path = "../ui" }
                harness-transcript = { path = "../transcript" }
            """,
            "features/read": "",
        }), [
            "crates/ui/Cargo.toml cannot depend on harness-read",
            "crates/ui/Cargo.toml cannot depend on harness-workspace",
            "crates/workspace/Cargo.toml cannot depend on gpui",
        ])

    def test_shared_controls_have_one_implementation(self):
        self.assertEqual(self.check({
            "crates/ui": "",
            "crates/shell": "",
            "features/task": "",
        }, {
            "crates/ui": "pub struct Button;\npub struct IconButton;",
            "crates/shell": "fn keycap() {}\nimpl gpui::EntityInputHandler for LocalInput {}",
            "features/task": "fn action() {\n    row().cursor_pointer()\n        .tab_index(0);\n}",
        }), [
            "crates/shell/src/lib.rs:1 use keycap from crates/ui",
            "crates/shell/src/lib.rs:2 use EntityInputHandler from crates/input",
            "crates/ui/src/lib.rs:2 duplicates Button in crates/ui/src/lib.rs:1",
            "features/task/src/lib.rs:2 use a shared button or list action from crates/ui",
        ])

    def test_theme_cannot_cross_named_or_anonymous_component_boundaries(self):
        self.assertEqual(self.check({
            "crates/ui": "",
            "crates/shell": "",
            "features/task": "",
        }, {
            "crates/ui": "struct Legacy { palette: Theme }\nstruct Cached(pub(crate) Option<&'static Theme>);",
            "crates/shell": (
                "use harness_ui::{row, Theme as Palette};\n"
                "fn paint(value: &mut Palette) {}\n"
                "type Callback = fn(&str, harness_ui::Theme);\n"
                "fn install(cb: impl FnOnce(&'static Theme)) {}\n"
                "fn draw(_: \n &crate::Theme) {}\n"
                "fn main() { let f = |tokens: Theme| tokens; }"
            ),
            "features/task": "fn render(color: Theme) {}",
        }), [
            f"{path}/src/lib.rs:{line} resolve Theme::current() at render time"
            for path, lines in [
                ("crates/shell", [2, 3, 4, 6, 7]),
                ("crates/ui", [1, 2]),
                ("features/task", [1]),
            ] for line in lines
        ])

    def test_only_the_shared_theme_store_holds_the_palette(self):
        directory = self.root / "crates/ui/src"
        directory.mkdir(parents=True)
        (directory / "theme.rs").write_text(
            "struct ThemeStore { palette: Theme, mode: String }\n"
            "struct Cached { palette: Theme }\n"
            "impl Theme { pub fn from_appearance(window: WindowAppearance) -> Self { todo!() } }"
        )
        self.assertEqual(self.check({"crates/ui": "", "app": ""}, {
            "app": "fn draw() { let _ = harness_ui::Theme :: from_appearance(window.appearance()); }",
        }), [
            "app/src/lib.rs:1 resolve Theme::current() at render time",
            "crates/ui/src/theme.rs:2 resolve Theme::current() at render time",
            "crates/ui/src/theme.rs:3 resolve Theme::current() at render time",
        ])

    def test_wire_preferences_and_local_theme_lookups_are_valid(self):
        self.assertEqual(self.check({
            "crates/shell": "",
            "crates/wire": "",
        }, {
            "crates/wire": "pub struct DeviceSettings { pub theme: Option<Theme> }",
            "crates/shell": r"""
                use harness_ui::{row, Theme, column};
                struct Settings { theme: Option<String> }
                fn from_appearance(appearance: WindowAppearance) -> String { todo!() }
                fn update(theme: &str, style: wire::Theme) {
                    let palette: Theme = Theme::current();
                    let request = Settings { theme: Some(theme.into()) };
                    apply(request, Theme::mode());
                    let _ = r#"fn example(_: Theme) { Theme::from_appearance(); }"#;
                    // fn draw(theme: Theme)
                }
            """,
        }), [])

    def test_control_uses_and_sample_code_are_not_declarations(self):
        self.assertEqual(self.check({
            "crates/input": "",
            "crates/shell": "",
        }, {
            "crates/input": "struct TextInput; impl EntityInputHandler for TextInput {}",
            "crates/shell": r'''
                // struct Tooltip;
                /* fn icon_button() {} */
                const CODE: &str = r##"row().cursor_pointer().hover("fn keycap()")"##;
                impl Tab {
                    fn icon(&self) -> &str { "file" }
                    fn activate(&self) {
                        icon_button("open", self.icon(), "Open", theme).on_click(open);
                    }
                }
            ''',
        }), [])

    def test_rejects_renamed_optional_sibling_and_target_specific_transport(self):
        self.assertEqual(self.check({
            "features/edit": """
                [dependencies]
                other = { package = "harness-read", path = "../read", optional = true }
                [target.'cfg(windows)'.dependencies]
                api = { package = "harness-transport", path = "../../crates/transport" }
            """,
            "features/read": "",
            "crates/transport": "",
        }), [
            "features/edit/Cargo.toml cannot depend on harness-read",
            "features/edit/Cargo.toml cannot depend on harness-transport",
        ])

    def test_rejects_hidden_runtime_dependencies(self):
        self.assertEqual(self.check({
            "crates/session": '[dependencies]\nview = { package = "gpui", version = "0.2" }',
            "crates/ui": '[build-dependencies]\nharness-session = { path = "../session" }',
            "crates/wire": '[dependencies]\nprost = "0.14"\ntokio = "1"',
            "features/bash": '[dependencies]\nreqwest = "0.12"',
            "crates/unknown": "",
        }), [
            "crates/session/Cargo.toml cannot depend on gpui",
            "crates/ui/Cargo.toml cannot depend on harness-session",
            "crates/unknown/Cargo.toml has no dependency policy",
            "crates/wire/Cargo.toml cannot depend on tokio",
            "features/bash/Cargo.toml cannot depend on reqwest",
        ])


if __name__ == "__main__":
    unittest.main()
