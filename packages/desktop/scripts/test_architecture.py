"""Exercise the desktop boundary checker with real, offline Cargo workspaces."""
from graphlib import TopologicalSorter
from pathlib import Path
import runpy
import tempfile
import unittest


checker = runpy.run_path(str(Path(__file__).with_name("check-architecture.py")))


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
            (directory / "src").mkdir(parents=True)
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

    def test_minimal_app_can_omit_every_feature(self):
        self.assertEqual(self.check({
            "app": '[dependencies]\nharness-search = { path = "../features/search" }',
            "features/search": "",
        }), ["app/Cargo.toml must declare harness-search as optional"])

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
