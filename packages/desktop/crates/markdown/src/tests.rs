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
        assert_eq!(style("🦀").background_color, Some(theme.hover.into()));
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

#[test]
fn fenced_copy_excludes_headers_line_numbers_and_neighboring_text() {
    let source =
        "Before\n\n```rust [src/main.rs]\n  fn main() {}\n\n```\n\nAfter\n\n```sh\n$ echo hello";
    let blocks = document::split(source, &Theme::light());
    assert_eq!(blocks.len(), 4);
    let document::Kind::Code(info) = &blocks[1].kind else {
        panic!("expected a fenced block");
    };
    assert_eq!(super::block::code_info(info), ("rust", Some("src/main.rs")));
    assert_eq!(blocks[1].text, "  fn main() {}\n\n");
    assert_eq!(blocks[3].text, "$ echo hello");
}

#[test]
fn empty_fences_and_nested_fences_keep_distinct_copy_targets() {
    let source = "```\n```\n\n- Check\n\n  ```rust\n  let a = 42;\n  ```\n";
    let codes = document::split(source, &Theme::dark())
        .into_iter()
        .filter(|part| matches!(part.kind, document::Kind::Code(_)))
        .map(|part| part.text)
        .collect::<Vec<_>>();
    assert_eq!(codes, ["", "let a = 42;\n"]);
}

#[test]
fn only_inline_code_uses_fixed_width_runs_and_padding_is_visual() {
    let source = "**a** `🦀` b";
    let theme = Theme::dark();
    let (text, runs, padding) =
        super::block::inline_runs(parse(source, &theme), gpui::TextStyle::default(), "Mono");
    assert_eq!(super::plain_text(source, &theme), "a 🦀 b");
    assert_eq!(text, "a  🦀  b");
    assert_eq!(padding, [2, 7]);
    let mut offset = 0;
    for run in runs {
        let fragment = &text[offset..offset + run.len];
        assert_eq!(run.font.family.as_ref() == "Mono", fragment == " 🦀 ");
        offset += run.len;
    }
    assert_eq!(offset, text.len());
}
