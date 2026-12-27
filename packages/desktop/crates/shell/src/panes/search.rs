//! Field ownership and change notifications for locally filtered views.
use gpui::{App, Context, Div, Entity, Subscription, Window, prelude::*, px};
use harness_input::{Changed, Placeholder, TextInput};
use harness_locales::tt;
use harness_ui::pane;

pub(super) struct Search {
    pub(super) field: Entity<TextInput>,
    _watch: Subscription,
}

impl Search {
    pub(super) fn new<T: 'static>(window: &mut Window, cx: &mut Context<T>) -> Self {
        let field = cx.new(|cx| {
            TextInput::single_line(
                Placeholder::Localized(|| tt("common.action.search")),
                window,
                cx,
            )
        });
        Self::from_field(field, cx)
    }

    pub(super) fn from_field<T: 'static>(field: Entity<TextInput>, cx: &mut Context<T>) -> Self {
        let watch = cx.subscribe(&field, |_, _, _: &Changed, cx| cx.notify());
        Self {
            field,
            _watch: watch,
        }
    }

    pub(super) fn field(&self) -> Div {
        pane::field(tt("common.action.search"), self.field.clone())
            .px(px(12.))
            .pt(px(8.))
    }

    pub(super) fn empty(query: &str, empty: &'static str) -> Div {
        let (title, detail) = if query.is_empty() {
            (empty, "")
        } else {
            (
                tt("common.search.noResults"),
                tt("common.search.refineHint"),
            )
        };
        pane::empty("search", title, detail)
    }

    pub(super) fn query(&self, cx: &App) -> String {
        self.field.read(cx).value().trim().to_lowercase()
    }
}

pub(super) fn matches(query: &str, fields: &[&str]) -> bool {
    query.split_whitespace().all(|term| {
        fields
            .iter()
            .any(|field| field.to_lowercase().contains(term))
    })
}

#[cfg(test)]
mod tests {
    use super::matches;
    #[test]
    fn search_accepts_namespaced_commands_and_words_from_different_fields() {
        let fields = ["/frontend:test", "Project", "Проверка"];
        assert!(matches("/frontend:t проверка", &fields));
        assert!(matches("test proj", &fields));
        assert!(!matches("test builtin", &fields));
        assert!(matches("", &fields));
    }
}
