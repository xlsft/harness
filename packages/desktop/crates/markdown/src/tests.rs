use gpui::{FontStyle, FontWeight};
use harness_ui::Theme;

use super::{document, paragraphs, render};

fn parse(source: &str, theme: &Theme) -> document::Document {
    document::parse(source, theme, |_| {})
}

#[test]
fn nested_emphasis_and_code_use_ordered_utf8_ranges() {
    for theme in [Theme::dark(), Theme::light()] {
        let doc = parse("∑ **one *二* `🦀`** ~~done~~", &theme);
        assert_eq!(doc.text, "∑ one 二 🦀 done");
        let runs = doc.highlights;
        assert!(runs.windows(2).all(|pair| pair[0].0.end <= pair[1].0.start));
        let style = |word: &str| {
            runs.iter()
                .find(|(range, _)| &doc.text[range.clone()] == word)
                .unwrap()
                .1
        };
        assert_eq!(style("二").font_weight, Some(FontWeight::BOLD));
        assert_eq!(style("二").font_style, Some(FontStyle::Italic));
        assert_eq!(style("🦀").background_color, Some(theme.raised.into()));
        assert_eq!(style("🦀").font_style, None);
        assert!(style("done").strikethrough.is_some());
        assert_eq!(style("done").font_weight, None);
    }
}

#[test]
fn lists_keep_numbering_and_tables_keep_cell_boundaries() {
    let source =
        "# Tasks\n\n3. Build\n   - [x] Check\n4. Verify\n\nTool | Status\n--- | ---\nTest | OK";
    let doc = parse(source, &Theme::dark());
    assert_eq!(
        doc.text,
        "Tasks\n\n3. Build\n  • [x] Check\n4. Verify\n\nTool │ Status\nTest │ OK"
    );
}

#[test]
fn markup_and_destinations_stay_inert() {
    let source = "[label](javascript:alert) ![alt](file:///private) <b>text</b>";
    let doc = parse(source, &Theme::light());
    assert_eq!(doc.text, "label alt <b>text</b>");
}

#[test]
fn streamed_code_preserves_literal_whitespace_and_incomplete_markup() {
    let source = "> Result\n\n```text\n  **raw**\n\n🦀";
    let theme = Theme::dark();
    for (index, _) in source.char_indices() {
        render(&source[..index], &theme);
    }
    assert_eq!(parse(source, &theme).text, "│ Result\n\n  **raw**\n\n🦀");
}

#[test]
fn paragraph_spacing_does_not_split_code_or_lists() {
    let theme = Theme::light();
    let source = "Hello\n\n```\na\n\nb\n```\n\n- one\n- two\n\n**end**";
    assert_eq!(paragraphs(source, &theme).len(), 4);
    assert!(paragraphs("", &theme).is_empty());
}
