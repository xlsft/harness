use std::time::Duration;

use gpui::{App, ClipboardItem, ElementId, Task, Timer, Window, prelude::*};
use harness_locales::tt;

use crate::{Theme, icon_button};

const COPY_FEEDBACK: Duration = Duration::from_millis(1200);

/// A clipboard action with per-button confirmation and a lazy text source.
#[derive(IntoElement)]
pub struct CopyButton {
    id: ElementId,
    glyph: &'static str,
    label: &'static str,
    theme: Theme,
    source: Box<dyn Fn() -> String>,
    disabled: bool,
}

/// Create a copy button. Supply the disabled reason as the label when no text is available.
pub fn copy_button(
    id: impl Into<ElementId>,
    glyph: &'static str,
    label: &'static str,
    theme: Theme,
    source: impl Fn() -> String + 'static,
) -> CopyButton {
    CopyButton {
        id: id.into(),
        glyph,
        label,
        theme,
        source: Box::new(source),
        disabled: false,
    }
}

impl CopyButton {
    /// Disable activation without hiding the reason for the unavailable action.
    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }
}

impl RenderOnce for CopyButton {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let feedback = window.with_element_namespace(self.id.clone(), |window| {
            window.use_keyed_state("copy-feedback", cx, |_, _| None::<Task<()>>)
        });
        let copied = !self.disabled && feedback.read(cx).is_some();
        let (glyph, label) = if copied {
            ("check", tt("common.status.copied"))
        } else {
            (self.glyph, self.label)
        };
        icon_button(self.id, glyph, label, self.theme)
            .size(14.)
            .hit_size(26.)
            .selected(copied)
            .disabled(self.disabled)
            .on_click(move |_, _, cx| {
                let text = (self.source)();
                if text.is_empty() {
                    return;
                }
                cx.write_to_clipboard(ClipboardItem::new_string(text));
                feedback.update(cx, |task, cx| {
                    *task = Some(cx.spawn(async |feedback, cx| {
                        Timer::after(COPY_FEEDBACK).await;
                        let _ = feedback.update(cx, |task, cx| {
                            *task = None;
                            cx.notify();
                        });
                    }));
                    cx.notify();
                });
            })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{cell::Cell, rc::Rc};

    #[test]
    fn resolving_a_clipboard_payload_is_deferred_until_activation() {
        let reads = Rc::new(Cell::new(0));
        let count = reads.clone();
        let control = copy_button("copy", "clipboard", "Copy", Theme::dark(), move || {
            count.set(count.get() + 1);
            "actual text".into()
        });
        assert_eq!(reads.get(), 0);
        assert_eq!((control.source)(), "actual text");
        assert_eq!(reads.get(), 1);
    }
}
