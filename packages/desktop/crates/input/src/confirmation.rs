use crate::TextInput;
use gpui::{App, AppContext, Context, Div, Entity, Focusable, Subscription, Window};
use harness_locales::format_tt;
use harness_ui::{Theme, pane};

/// Exact-name confirmation shared by destructive actions.
pub struct Confirmation {
    target: String,
    input: Entity<TextInput>,
    _watch: Subscription,
}

impl Focusable for Confirmation {
    fn focus_handle(&self, cx: &App) -> gpui::FocusHandle {
        self.input.read(cx).focus_handle(cx)
    }
}

impl Confirmation {
    /// Focus the empty response and refresh the form as composition or text changes.
    pub fn new<T: 'static>(target: String, window: &mut Window, cx: &mut Context<T>) -> Self {
        let input = cx.new(|cx| TextInput::single_line("", window, cx));
        window.focus(&input.read(cx).focus_handle(cx));
        Self {
            target,
            _watch: cx.observe(&input, |_, _, cx| cx.notify()),
            input,
        }
    }

    /// The exact name shown when the confirmation began.
    pub fn target(&self) -> &str {
        &self.target
    }

    /// Compare an existing form field with a nonempty name, preserving case and whitespace.
    pub fn matches(value: &str, expected: &str) -> bool {
        !expected.trim().is_empty() && value == expected
    }

    /// Check the committed response before enabling or executing an action.
    pub fn valid(&self, cx: &App) -> bool {
        let input = self.input.read(cx);
        !input.composing() && Self::matches(input.value(), &self.target)
    }

    /// Render the localized prompt with its single-line response field.
    pub fn field(&self, theme: Theme) -> Div {
        pane::field(
            format_tt("common.confirmation.typeName", &[&self.target]),
            self.input.clone(),
            theme,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[gpui::test]
    fn focused_confirmation_waits_for_ime_commit(cx: &mut gpui::TestAppContext) {
        use gpui::EntityInputHandler;
        let (owner, cx) = cx.add_window_view(|window, cx| TextInput::new("", window, cx));
        let form = owner.update_in(cx, |_, window, cx| {
            Confirmation::new("例".into(), window, cx)
        });
        cx.update(|window, cx| assert!(form.focus_handle(cx).is_focused(window)));
        form.input.update_in(cx, |field, window, cx| {
            assert!(field.focus_handle(cx).is_focused(window));
            field.replace_and_mark_text_in_range(None, "例", None, window, cx);
        });
        assert!(!cx.update(|_, cx| form.valid(cx)));
        form.input
            .update_in(cx, |field, window, cx| field.unmark_text(window, cx));
        assert!(cx.update(|_, cx| form.valid(cx)));
    }

    #[test]
    fn requires_exact_nonblank_name() {
        assert!(Confirmation::matches(" 例 ", " 例 "));
        for (value, target) in [
            ("", ""),
            (" ", " "),
            ("A", "a"),
            ("例", " 例 "),
            ("x", "xy"),
        ] {
            assert!(!Confirmation::matches(value, target));
        }
    }
}
