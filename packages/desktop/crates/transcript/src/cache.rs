//! Keep reusable data only for the rows GPUI measured in the current or previous frame.
use std::{cell::RefCell, collections::BTreeMap, sync::Arc};

use harness_ui::Theme;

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

type Playback = Option<(Arc<ReadAloud>, Option<&'static str>)>;

#[derive(Default)]
pub(super) struct Cache {
    appearance: Option<(Theme, &'static str)>,
    pub sources: Visible<usize, Arc<str>>,
    pub playback: Visible<usize, Playback>,
}

impl Cache {
    pub fn begin(&mut self) {
        let appearance = (Theme::current(), harness_locales::locale());
        if self.appearance != Some(appearance) {
            *self = Self {
                appearance: Some(appearance),
                ..Self::default()
            };
            return;
        }
        self.sources.advance();
        self.playback.advance();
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
    fn palette_or_language_change_drops_localized_hints() {
        let mut cache = Cache::default();
        cache.begin();
        assert!(cache.playback.get(1, || None).is_none());
        cache.appearance = Some((Theme::current(), "old-locale"));
        cache.begin();
        assert!(cache.playback.0.borrow().is_empty());
        let theme = if Theme::current() == Theme::light() {
            Theme::dark()
        } else {
            Theme::light()
        };
        cache.appearance = Some((theme, harness_locales::locale()));
        assert!(cache.playback.get(1, || None).is_none());
        cache.begin();
        assert!(cache.playback.0.borrow().is_empty());
    }
}
