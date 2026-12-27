//! Persist window geometry and session pane arrangements without storing session content.

use std::collections::{BTreeMap, HashMap};

use gpui::{Pixels, px};
use serde::{Deserialize, Serialize};

use crate::{
    Shell,
    navigation::{MAX_SIDEBAR_WIDTH, MIN_SIDEBAR_WIDTH, SIDEBAR_WIDTH},
    pane::{MIN_PANE_WIDTH, Sessions},
    panes::Pane,
};

/// Stable local preferences. Narrow-window overlays and session content stay in memory.
#[derive(Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Layout {
    sidebar_collapsed: bool,
    sidebar_width: Pixels,
    panes: BTreeMap<String, Pixels>,
    sessions: Sessions,
}

impl Default for Layout {
    fn default() -> Self {
        Self {
            sidebar_collapsed: false,
            sidebar_width: px(SIDEBAR_WIDTH),
            panes: BTreeMap::new(),
            sessions: Sessions::default(),
        }
    }
}

impl Layout {
    fn widths(&self) -> HashMap<Pane, Pixels> {
        self.panes
            .iter()
            .filter_map(|(id, width)| {
                let pane = Pane::from_id(id)?;
                // Outer splits can be narrower than a column's preferred stacking width.
                let width = if *width <= px(1.) {
                    px(MIN_PANE_WIDTH)
                } else {
                    *width
                };
                Some((pane, width))
            })
            .collect()
    }
}

impl Shell {
    /// Capture the window's preferences using the pane registry's stable identifiers.
    pub fn layout(&self) -> Layout {
        Layout {
            sidebar_collapsed: self.sidebar_collapsed,
            sessions: self.panes.snapshot(self.selected.as_deref(), self.scope),
            sidebar_width: self.sidebar_width,
            panes: self
                .panes
                .widths
                .iter()
                .map(|(pane, width)| (pane.id().to_owned(), *width))
                .collect(),
        }
    }

    /// Restore preferred splits before the first rendered frame.
    pub fn restore_layout(&mut self, layout: &Layout) {
        self.sidebar_collapsed = layout.sidebar_collapsed;
        self.sidebar_width = layout
            .sidebar_width
            .clamp(px(MIN_SIDEBAR_WIDTH), px(MAX_SIDEBAR_WIDTH));
        self.panes.widths = layout.widths();
        self.panes.sessions.clone_from(&layout.sessions);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unsupported_panes_do_not_discard_sibling_preferences() {
        let layout: Layout = serde_json::from_str(
            r#"{"sidebar_collapsed":true,"panes":{"browser":256,"files":725,"missing":520,"terminal":1}}"#,
        )
        .unwrap();
        assert!(layout.sidebar_collapsed);
        assert_eq!(layout.sidebar_width, px(SIDEBAR_WIDTH));
        assert_eq!(
            layout.widths(),
            HashMap::from([
                (Pane::Browser, px(256.)),
                (Pane::Files, px(725.)),
                (Pane::Terminal, px(MIN_PANE_WIDTH))
            ])
        );
    }
}
