use std::{collections::VecDeque, ops::Range};

const HISTORY_MAX_EDITS: usize = 256;
const HISTORY_MAX_BYTES: usize = 4 * 1024 * 1024;

struct Change {
    start: usize,
    removed: String,
    inserted: String,
    anchor: usize,
    head: usize,
}

impl Change {
    fn inserted_span(&self) -> Range<usize> {
        self.start..self.start + self.inserted.len()
    }
}

/// Retain only changed fragments. Entries after the cursor can be redone.
#[derive(Default)]
pub(super) struct History {
    entries: VecDeque<Change>,
    cursor: usize,
    pending: Option<Change>,
}

impl History {
    // Keep uncommitted IME replacements together without discarding redo on cancellation.
    pub fn stage(
        &mut self,
        target: Range<usize>,
        removed: &str,
        inserted: &str,
        selection: (usize, usize),
    ) {
        if let Some(change) = self.pending.as_mut()
            && change.inserted_span() == target
        {
            change.inserted = inserted.to_owned();
            return;
        }
        self.commit();
        self.pending = Some(Change {
            start: target.start,
            removed: removed.to_owned(),
            inserted: inserted.to_owned(),
            anchor: selection.0,
            head: selection.1,
        });
    }

    pub fn commit(&mut self) {
        let Some(change) = self.pending.take() else {
            return;
        };
        if change.inserted == change.removed {
            return;
        }
        self.entries.truncate(self.cursor);
        self.entries.push_back(change);
        let mut bytes: usize = self
            .entries
            .iter()
            .map(|e| e.inserted.len() + e.removed.len())
            .sum();
        while bytes > HISTORY_MAX_BYTES || self.entries.len() > HISTORY_MAX_EDITS {
            let Some(oldest) = self.entries.pop_front() else {
                break;
            };
            bytes -= oldest.inserted.len() + oldest.removed.len();
        }
        self.cursor = self.entries.len();
    }

    pub fn undo(&mut self, text: &mut String) -> Option<(usize, usize)> {
        let index = self.cursor.checked_sub(1)?;
        let change = &self.entries[index];
        text.replace_range(change.inserted_span(), &change.removed);
        self.cursor = index;
        Some((change.anchor, change.head))
    }

    pub fn redo(&mut self, text: &mut String) -> Option<(usize, usize)> {
        let change = self.entries.get(self.cursor)?;
        text.replace_range(
            change.start..change.start + change.removed.len(),
            &change.inserted,
        );
        self.cursor += 1;
        let end = change.inserted_span().end;
        Some((end, end))
    }
}
