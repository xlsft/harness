use crate::history::History;
use std::ops::Range;
use unicode_segmentation::UnicodeSegmentation;

#[derive(Default)]
pub(super) struct Buffer {
    history: History,
    pub text: String,
    pub anchor: usize,
    pub head: usize,
    pub marked: Option<Range<usize>>,
}

impl Buffer {
    pub fn reset(&mut self, text: String) {
        *self = Self {
            anchor: text.len(),
            head: text.len(),
            text,
            ..Default::default()
        };
    }

    pub fn undo(&mut self) -> bool {
        let Some(selection) = self.history.undo(&mut self.text) else {
            return false;
        };
        (self.anchor, self.head) = selection;
        self.marked = None;
        true
    }

    pub fn redo(&mut self) -> bool {
        let Some(selection) = self.history.redo(&mut self.text) else {
            return false;
        };
        (self.anchor, self.head) = selection;
        self.marked = None;
        true
    }

    pub fn word(&self, forward: bool) -> usize {
        if forward {
            return self.text[self.head..]
                .unicode_word_indices()
                .next()
                .map_or(self.text.len(), |(index, word)| {
                    self.head + index + word.len()
                });
        }
        self.text[..self.head]
            .unicode_word_indices()
            .next_back()
            .map_or(0, |(i, _)| i)
    }

    pub fn selection(&self) -> Range<usize> {
        self.head.min(self.anchor)..self.head.max(self.anchor)
    }

    pub fn unmark(&mut self) {
        self.history.commit();
        self.marked = None;
    }

    pub fn select(&mut self, index: usize, extend: bool) {
        self.unmark();
        self.head = index;
        if !extend {
            self.anchor = index;
        }
    }

    pub fn adjacent(&self, forward: bool) -> usize {
        if forward {
            return self.text[self.head..]
                .graphemes(true)
                .next()
                .map_or(self.head, |s| self.head + s.len());
        }
        self.text[..self.head]
            .grapheme_indices(true)
            .next_back()
            .map_or(0, |(i, _)| i)
    }

    pub fn line(&self, index: usize) -> Range<usize> {
        let start = self.text[..index].rfind('\n').map_or(0, |i| i + 1);
        let end = self.text[index..]
            .find('\n')
            .map_or(self.text.len(), |i| index + i);
        start..end
    }

    pub fn click(&mut self, index: usize, clicks: usize, extend: bool) {
        if clicks < 2 || extend {
            return self.select(index, extend);
        }
        let range = if clicks == 2 {
            self.text
                .split_word_bound_indices()
                .map(|(start, part)| start..start + part.len())
                .find(|part| part.contains(&index) || part.end == self.text.len())
                .unwrap_or_default()
        } else {
            self.line(index)
        };
        self.anchor = range.start;
        self.select(range.end, true);
    }

    pub fn delete_to(&mut self, index: usize) -> bool {
        let target = if self.anchor == self.head {
            index.min(self.head)..index.max(self.head)
        } else {
            self.selection()
        };
        if target.is_empty() {
            return false;
        }
        self.replace(Some(target), "");
        true
    }

    pub fn replace(&mut self, range: Option<Range<usize>>, text: &str) {
        self.stage(range, text);
        self.unmark();
    }

    fn stage(&mut self, range: Option<Range<usize>>, text: &str) -> Range<usize> {
        let target = range
            .or_else(|| self.marked.clone())
            .unwrap_or_else(|| self.selection());
        self.history.stage(
            target.clone(),
            &self.text[target.clone()],
            text,
            (self.anchor, self.head),
        );
        let span = target.start..target.start + text.len();
        self.text.replace_range(target, text);
        self.head = span.end;
        self.anchor = span.end;
        span
    }

    pub fn compose(
        &mut self,
        range: Option<Range<usize>>,
        text: &str,
        selection: Option<Range<usize>>,
    ) {
        let span = self.stage(range, text);
        if text.is_empty() {
            self.unmark();
            return;
        }
        // The IME reports the selected range relative to the new marked text.
        if let Some(selection) = selection {
            let selection = bytes(text, selection);
            self.anchor = span.start + selection.start;
            self.head = span.start + selection.end;
        }
        self.marked = Some(span);
    }

    pub fn utf16(&self, range: Range<usize>) -> Range<usize> {
        let start = self.text[..range.start].encode_utf16().count();
        start..start + self.text[range].encode_utf16().count()
    }
}

pub(super) fn bytes(text: &str, range: Range<usize>) -> Range<usize> {
    // Clamp out-of-bounds and half-surrogate offsets to a valid scalar boundary.
    let mut units = 0;
    let mut start = None;
    for (index, c) in text.char_indices() {
        if units >= range.start {
            let first = *start.get_or_insert(index);
            if units >= range.end {
                return first..index;
            }
        }
        units += c.len_utf16();
    }
    start.unwrap_or(text.len())..text.len()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deletion_respects_graphemes_in_both_directions() {
        let mut editor = Buffer::default();
        editor.replace(None, "A👩🏽‍🚀e\u{301}");
        editor.delete_to(editor.adjacent(false));
        assert_eq!(editor.text, "A👩🏽‍🚀");
        editor.select(1, false);
        editor.delete_to(editor.adjacent(true));
        assert_eq!(editor.text, "A");
        assert_eq!(editor.selection(), 1..1);
    }

    #[test]
    fn composition_selection_is_local_to_the_inserted_text() {
        let mut editor = Buffer::default();
        editor.replace(None, "🙃\n");
        editor.compose(None, "你🌞好", Some(1..3));
        assert_eq!(editor.utf16(editor.selection()), 4..6);
        assert_eq!(editor.utf16(editor.marked.clone().unwrap()), 3..7);
        editor.compose(None, "你好", Some(2..2));
        editor.replace(None, "您好");
        assert_eq!(editor.text, "🙃\n您好");
        assert!(editor.marked.is_none());
        assert_eq!(editor.utf16(editor.selection()), 5..5);
    }

    #[test]
    fn cancelled_composition_keeps_surrounding_text() {
        let mut editor = Buffer::default();
        editor.replace(None, "ab");
        editor.compose(Some(1..1), "字", None);
        editor.compose(None, "", None);
        assert_eq!(editor.text, "ab");
        assert_eq!(editor.selection(), 1..1);
        assert!(editor.marked.is_none());
    }

    #[test]
    fn reversed_multiline_selection_is_replaced_once() {
        let mut editor = Buffer::default();
        editor.replace(None, "one\ntwo\nthree");
        editor.select(8, false);
        editor.select(3, true);
        editor.replace(None, " ");
        assert_eq!(editor.text, "one three");
        assert_eq!(editor.selection(), 4..4);
    }

    #[test]
    fn undo_restores_reversed_selection_and_redo_reapplies_paste() {
        let mut editor = Buffer::default();
        editor.reset("one two".to_owned());
        editor.select(4, true);
        editor.replace(None, "三\n🌍");
        assert!(editor.undo());
        assert_eq!(editor.text, "one two");
        assert_eq!((editor.anchor, editor.head), (7, 4));
        assert!(editor.redo());
        assert_eq!(editor.text, "one 三\n🌍");
        assert_eq!(editor.head, editor.text.len());
        assert!(editor.undo());
        editor.replace(None, "different");
        assert!(!editor.redo());
    }

    #[test]
    fn switching_drafts_discards_undo_redo_and_marked_text() {
        let mut editor = Buffer::default();
        editor.replace(None, "first");
        editor.replace(None, " second");
        assert!(editor.undo());
        editor.compose(None, "文", None);
        editor.reset("other".to_owned());
        assert!(!editor.undo());
        assert!(!editor.redo());
        assert!(editor.marked.is_none());
        assert_eq!(editor.text, "other");
        assert_eq!(editor.selection(), 5..5);
    }

    #[test]
    fn composition_commits_once_and_cancellation_preserves_redo() {
        let mut editor = Buffer::default();
        editor.reset("hello ".to_owned());
        editor.compose(None, "n", None);
        editor.compose(None, "ni", None);
        editor.replace(None, "你");
        assert!(editor.undo());
        assert_eq!(editor.text, "hello ");
        assert!(!editor.undo());
        editor.compose(None, "a", None);
        editor.compose(None, "", None);
        assert!(editor.redo());
        assert_eq!(editor.text, "hello 你");
        editor.compose(None, "好", None);
        editor.unmark();
        assert!(editor.undo());
        assert_eq!(editor.text, "hello 你");
    }

    #[test]
    fn undo_backspace_restores_a_caret_instead_of_selecting_the_deleted_character() {
        let mut editor = Buffer::default();
        editor.reset("🙃".to_owned());
        editor.delete_to(editor.adjacent(false));
        assert!(editor.undo());
        assert_eq!(editor.selection(), 4..4);
        assert_eq!(editor.text, "🙃");
    }

    #[test]
    fn word_selection_skips_punctuation_and_handles_non_ascii_text() {
        let mut editor = Buffer::default();
        editor.reset("déjà,\nпривет".to_owned());
        assert_eq!(editor.word(true), editor.text.len());
        editor.select(editor.word(false), true);
        assert_eq!(&editor.text[editor.selection()], "привет");
        editor.select(editor.word(false), false);
        assert_eq!(editor.head, 0);
        assert_eq!(editor.word(false), 0);
        editor.select(editor.word(true), true);
        assert_eq!(&editor.text[editor.selection()], "déjà");
    }

    #[test]
    fn utf16_ranges_round_trip_at_scalar_boundaries() {
        let mut editor = Buffer::default();
        editor.replace(None, "a🌍é\n");
        for i in 0..=editor.text.len() {
            if editor.text.is_char_boundary(i) {
                let range = i..editor.text.len();
                assert_eq!(bytes(&editor.text, editor.utf16(range.clone())), range);
            }
        }
        assert_eq!(bytes(&editor.text, 2..2), 5..5);
        assert_eq!(bytes(&editor.text, 3..usize::MAX), 5..8);
        assert_eq!(bytes(&editor.text, 99..100), 8..8);
    }
}

#[cfg(test)]
mod mouse {
    use super::*;

    #[test]
    fn repeated_clicks_select_unicode_words_and_logical_lines() {
        let mut buffer = Buffer::default();
        buffer.reset("one\nпривет 🌍\n".into());
        buffer.click(6, 2, false);
        assert_eq!(&buffer.text[buffer.selection()], "привет");
        buffer.click(6, 3, false);
        assert_eq!(&buffer.text[buffer.selection()], "привет 🌍");
        buffer.click(0, 1, true);
        assert_eq!(&buffer.text[buffer.selection()], "one\n");
        buffer.click(buffer.text.len(), 3, false);
        assert!(buffer.selection().is_empty());
    }
}
