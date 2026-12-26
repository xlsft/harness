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

    def test_checks_nested_feature_sources_without_a_cargo_build(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory) / "desktop"
            legacy = root.parent / "legacy/web/app/i18n/locales"
            legacy.mkdir(parents=True)
            for locale in ("ru", "zh-Hans"):
                (legacy / f"{locale}.json").write_text(json.dumps({"Browse": "translated"}))
            packs = root / "crates/locales/src"
            packs.mkdir(parents=True)
            (packs / "ru.json").write_text(json.dumps({"Move {0} to {1}": "{1} {0}"}))
            (packs / "zh-Hans.json").write_text(json.dumps({"Move {0} to {1}": "{0} {0}"}))
            feature = root / "features/files/move/src/card.rs"
            feature.parent.mkdir(parents=True)
            feature.write_text('tt("Move");\nformat_tt("Move {0} to {1}", &[&file, &target]);\ntt("Browse");')
            self.assertEqual(list(checker["check"](root)), [
                "features/files/move/src/card.rs:1: ru missing translation for 'Move'",
                "features/files/move/src/card.rs:1: zh-Hans missing translation for 'Move'",
                "features/files/move/src/card.rs:2: zh-Hans placeholder mismatch for 'Move {0} to {1}'",
            ])
            (packs / "ru.json").write_text(json.dumps({"Browse": "another copy"}))
            self.assertIn(
                "crates/locales/src/ru.json: remove duplicate web translation for 'Browse'",
                list(checker["check"](root)),
            )


if __name__ == "__main__":
    unittest.main()
