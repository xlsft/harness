//! Keep reusable data only for the rows GPUI measured in the current or previous frame.
use std::{
    cell::RefCell,
    collections::{BTreeMap, BTreeSet},
    rc::Rc,
    sync::Arc,
};

use harness_markdown::Prepared;
use harness_ui::{Diff, Previews, Theme};
use harness_workspace::Card;

use crate::ReadAloud;

pub(super) struct Visible<K, V>(RefCell<BTreeMap<K, (bool, V)>>);

impl<K, V> Default for Visible<K, V> {
    fn default() -> Self {
        Self(RefCell::default())
    }
}

impl<K: Ord, V: Clone> Visible<K, V> {
    pub fn get(&self, key: K, prepare: impl FnOnce() -> V) -> V {
        let mut entries = self.0.borrow_mut();
        let (seen, value) = entries.entry(key).or_insert_with(|| (true, prepare()));
        *seen = true;
        value.clone()
    }

    fn advance(&mut self) {
        self.0.get_mut().retain(|_, (seen, _)| std::mem::take(seen));
    }
}

impl Visible<usize, u64> {
    /// One small token per visible immutable image batch. A reloaded log or
    /// invalidated tool must not reuse the previous row's decoding state.
    pub fn previews(&self, index: usize) -> Previews {
        use std::sync::atomic::{AtomicU64, Ordering};
        static NEXT: AtomicU64 = AtomicU64::new(1);
        Previews::for_revision(self.get(index, || NEXT.fetch_add(1, Ordering::Relaxed)))
    }
}

type Playback = Option<(Arc<ReadAloud>, Option<&'static str>)>;

#[derive(Default)]
pub(super) struct Cache {
    appearance: Option<(u64, &'static str)>,
    markdown: Visible<(usize, usize, usize), Prepared>,
    pub message_images: Visible<usize, u64>,
    pub tool_images: Visible<usize, u64>,
    pub sources: Visible<usize, Arc<str>>,
    pub playback: Visible<usize, Playback>,
    pub tools: Visible<usize, (Rc<Card>, Option<Diff>)>,
    pub groups: Visible<usize, Option<String>>,
}

impl Cache {
    /// Durable frames are immutable. A stream only appends to its blocks and the
    /// final message has its own event index, even when it replaces a virtual row.
    pub fn markdown(&self, event: usize, part: usize, text: &str) -> Prepared {
        self.markdown
            .get((event, part, text.len()), || Prepared::new(text))
    }

    // Tool rows can move on rewind or when an inline presentation is replaced.
    pub fn invalidate_tools(
        &mut self,
        dirty: &BTreeSet<usize>,
        rows: usize,
        capabilities_changed: bool,
    ) {
        let keep = |index: &usize| !capabilities_changed && *index < rows && !dirty.contains(index);
        self.tool_images.0.get_mut().retain(|index, _| keep(index));
        self.tools.0.get_mut().retain(|index, _| keep(index));
        self.groups.0.get_mut().retain(|index, _| keep(index));
    }

    pub fn begin(&mut self) {
        let appearance = (Theme::revision(), harness_locales::locale());
        if self.appearance != Some(appearance) {
            *self = Self {
                appearance: Some(appearance),
                ..Self::default()
            };
            return;
        }
        self.markdown.advance();
        self.message_images.advance();
        self.tool_images.advance();
        self.sources.advance();
        self.playback.advance();
        self.tools.advance();
        self.groups.advance();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_active_blocks_survive_the_next_frame() {
        let mut entries = Visible::default();
        assert_eq!(entries.get(7, || "initial"), "initial");
        entries.advance();
        assert_eq!(entries.get(7, || panic!("already prepared")), "initial");
        entries.advance();
        entries.advance();
        assert_eq!(entries.get(7, || "revisited"), "revisited");
    }

    #[test]
    fn deltas_and_the_final_frame_each_get_their_own_revision() {
        let mut cache = Cache::default();
        cache.begin();
        cache.markdown(2, 0, "a");
        cache.markdown(2, 0, "a");
        assert_eq!(cache.markdown.0.borrow().len(), 1);
        cache.begin();
        cache.markdown(2, 0, "ab");
        cache.begin();
        cache.markdown(5, 0, "xy");
        assert!(cache.markdown.0.borrow().contains_key(&(5, 0, 2)));
        cache.begin();
        assert_eq!(cache.markdown.0.borrow().len(), 1);
    }

    #[test]
    fn tool_updates_invalidate_changed_rows_and_removed_tail_only() {
        let mut cache = Cache::default();
        for i in 0..3 {
            assert!(cache.groups.get(i, || None).is_none());
        }
        cache.invalidate_tools(&[0].into(), 2, false);
        assert_eq!(
            cache.groups.0.borrow().keys().copied().collect::<Vec<_>>(),
            [1]
        );
        cache.invalidate_tools(&BTreeSet::new(), 2, true);
        assert!(cache.groups.0.borrow().is_empty());
    }

    #[test]
    fn image_tokens_expire_with_rows_and_changed_tools_get_new_tokens() {
        let mut cache = Cache::default();
        cache.begin();
        cache.message_images.previews(3);
        cache.tool_images.previews(3);
        let token = |images: &Visible<usize, u64>| images.0.borrow()[&3].1;
        let original = token(&cache.tool_images);
        let message = token(&cache.message_images);
        assert_ne!(original, message);
        cache.begin();
        cache.tool_images.previews(3);
        assert_eq!(original, token(&cache.tool_images));
        cache.invalidate_tools(&[3].into(), 4, false);
        cache.tool_images.previews(3);
        assert_ne!(original, token(&cache.tool_images));
        assert_eq!(message, token(&cache.message_images));
        cache.begin();
        assert!(cache.message_images.0.borrow().is_empty());
        cache.begin();
        assert!(cache.tool_images.0.borrow().is_empty());
    }

    #[test]
    fn palette_or_language_change_drops_localized_hints() {
        let mut cache = Cache::default();
        cache.begin();
        assert!(cache.playback.get(1, || None).is_none());
        cache.appearance = Some((Theme::revision(), "old-locale"));
        cache.begin();
        assert!(cache.playback.0.borrow().is_empty());
        cache.appearance = Some((Theme::revision().wrapping_sub(1), harness_locales::locale()));
        assert!(cache.playback.get(1, || None).is_none());
        cache.begin();
        assert!(cache.playback.0.borrow().is_empty());
    }
}
