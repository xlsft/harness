"""Regression tests for Rust translation calls in optional desktop features."""
import json
from pathlib import Path
import runpy
import tempfile
import unittest


checker = runpy.run_path(str(Path(__file__).with_name("check-locales.py")))


class LocaleTests(unittest.TestCase):
    def test_ignores_examples_without_skipping_following_labels(self):
        source = r'''
            // tt("Comment")
            /* tt("Example") */
            let example = r#"tt("Sample")"#;
            let quote = '"';
            tt("Message with \"quotes\"");
            format_tt(
                r#"Text "{0}""#,
                &[&text],
            );
        '''
        self.assertEqual(list(checker["messages"](source)), [
            (6, 'Message with "quotes"'),
            (7, 'Text "{0}"'),
        ])

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.packs = self.root / "crates/locales/src"
        self.packs.mkdir(parents=True)
        for tag in ("en", "ru", "zh-Hans"):
            (self.packs / f"{tag}.json").write_text(json.dumps({
                "files.action.moveTo": "Move {0} to {1}" if tag == "en" else "{1} {0}",
                "files.view2": "Files",
            }))

    def problems(self):
        return list(checker["check"](self.root))

    def test_checks_rust_sources_and_tests_without_a_cargo_build(self):
        for path in ("app/tests/menu.rs", "crates/ui/src/lib.rs", "features/files/move/src/card.rs"):
            source = self.root / path
            source.parent.mkdir(parents=True)
            source.write_text('tt("files.view2");\nformat_tt("files.action.moveTo", &[&a, &b]);')
            self.assertEqual(self.problems(), [])
            source.write_text('tt("Open folder");\nformat_tt("files.missing", &[&a]);')
            self.assertEqual(self.problems(), [
                f"{path}:1: invalid message ID 'Open folder'",
                f"{path}:2: unknown ID 'files.missing'",
            ])
            source.unlink()

    def test_compares_all_ids_and_placeholder_multiplicity_even_without_calls(self):
        (self.packs / "ru.json").write_text(json.dumps({
            "files.action.moveTo": "{0} {0}",
            "files.other": "Other",
        }))
        self.assertEqual(self.problems(), [
            "crates/locales/src/ru.json: missing translation for 'files.view2'",
            "crates/locales/src/ru.json: unknown ID 'files.other'",
            "crates/locales/src/ru.json: placeholder mismatch for 'files.action.moveTo'",
        ])

    def test_rejects_nonsemantic_ids(self):
        for key in ("files", "Files.open", "files.Open", "files.open_file", "files..open"):
            with self.subTest(key=key):
                (self.packs / "en.json").write_text(json.dumps({key: "Browse"}))
                self.assertEqual(self.problems(), [
                    f"crates/locales/src/en.json: invalid message ID {key!r}",
                ])

    def test_rejects_duplicates_and_invalid_values(self):
        file = self.packs / "zh-Hans.json"
        for payload, reason in [
            ('{"a.b":"one","a.b":"two"}', "duplicate ID"),
            ('{"a.b":" "}', "nonempty string"),
            ('{"a.b":{"c":"Nested"}}', "nonempty string"),
            ('[]', "nonempty object"),
            ('{}', "nonempty object"),
        ]:
            with self.subTest(payload=payload):
                file.write_text(payload)
                self.assertIn(reason, self.problems()[0])

    def test_requires_all_native_catalogs(self):
        (self.packs / "en.json").unlink()
        self.assertTrue(self.problems()[0].startswith("crates/locales/src/en.json:"))


if __name__ == "__main__":
    unittest.main()
