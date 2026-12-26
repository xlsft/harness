use crate::{Changed, TextInput};
use gpui::{App, AppContext, Context, Div, Entity, Subscription, Window};
use harness_locales::format_tt;
use harness_ui::{Theme, pane};

/// Exact-name confirmation shared by destructive actions.
pub struct Confirmation {
    target: String,
    input: Entity<TextInput>,
    _watch: Subscription,
}

impl Confirmation {
    /// Start with an empty response and refresh the owning form on each edit.
    pub fn new<T: 'static>(target: String, window: &mut Window, cx: &mut Context<T>) -> Self {
        let input = cx.new(|cx| TextInput::single_line("", window, cx));
        Self {
            target,
            _watch: cx.subscribe(&input, |_, _, _: &Changed, cx| cx.notify()),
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
            format_tt("Type {0} to confirm", &[&self.target]),
            self.input.clone(),
            theme,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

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
