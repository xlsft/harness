//! Localized desktop messages by semantic ID with positional substitutions.

use std::{
    collections::BTreeMap,
    fmt::{Display, Write},
    sync::{
        LazyLock,
        atomic::{AtomicUsize, Ordering},
    },
};

type Catalog = BTreeMap<String, String>;

/// Language tags accepted by the native application, with the fallback first.
pub const SUPPORTED: &[&str] = &["en", "ru", "zh-Hans"];

static ACTIVE: AtomicUsize = AtomicUsize::new(0);
static ENGLISH: LazyLock<Catalog> = LazyLock::new(|| catalog(include_str!("en.json")));
static RUSSIAN: LazyLock<Catalog> = LazyLock::new(|| catalog(include_str!("ru.json")));
static CHINESE: LazyLock<Catalog> = LazyLock::new(|| catalog(include_str!("zh-Hans.json")));

fn catalog(json: &str) -> Catalog {
    serde_json::from_str(json).expect("validated desktop catalog")
}

/// Return the active application language tag.
pub fn locale() -> &'static str {
    SUPPORTED[ACTIVE.load(Ordering::Relaxed)]
}

/// Return the language's own name for the language picker, or English for unknown tags.
pub fn native_name(tag: &str) -> &'static str {
    match tag {
        "ru" => "Русский",
        "zh-Hans" => "简体中文",
        _ => "English",
    }
}

/// Select a language for subsequent lookups. Unsupported tags leave the selection unchanged.
pub fn set_locale(tag: &str) -> bool {
    let Some(index) = SUPPORTED.iter().position(|&supported| supported == tag) else {
        return false;
    };
    ACTIVE.store(index, Ordering::Relaxed);
    true
}

/// Resolve a message ID in the active catalog, falling back to the English catalog.
pub fn tt(id: &'static str) -> &'static str {
    // Previously rendered labels can outlive a language switch.
    let catalog = match locale() {
        "ru" => &RUSSIAN,
        "zh-Hans" => &CHINESE,
        _ => &ENGLISH,
    };
    catalog
        .get(id)
        .or_else(|| ENGLISH.get(id))
        .map_or(id, String::as_str)
}

/// Translate a message, replacing positional placeholders once in translated order.
/// Placeholders with missing values remain visible.
pub fn format_tt(id: &'static str, values: &[&dyn Display]) -> String {
    substitute(tt(id), values)
}

fn substitute(message: &str, values: &[&dyn Display]) -> String {
    let mut result = String::with_capacity(message.len());
    for (index, segment) in message.split('{').enumerate() {
        if index == 0 {
            result.push_str(segment);
        } else if let Some((digits, tail)) = segment.split_once('}')
            && let Ok(position) = digits.parse::<usize>()
            && let Some(value) = values.get(position)
        {
            write!(result, "{value}{tail}").expect("writing to a string cannot fail");
        } else {
            result.push('{');
            result.push_str(segment);
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unknown_ids_remain_visible() {
        const UNKNOWN: &str = "test.missing";
        assert_eq!(tt(UNKNOWN), UNKNOWN);
    }

    #[test]
    fn substitutions_are_positional_and_do_not_expand_values() {
        assert_eq!(
            substitute("{1} {0} {1} {2} {key}", &[&"{1}", &42]),
            "42 {1} 42 {2} {key}"
        );
    }

    #[test]
    fn switching_changes_new_lookups_and_preserves_existing_labels() {
        assert_eq!(locale(), "en");
        assert!(set_locale("ru"));
        let old = tt("common.action.cancel");
        assert_eq!(old, "Отмена");
        assert!(set_locale("zh-Hans"));
        assert_eq!(tt("common.action.cancel"), "取消");
        assert_eq!(old, "Отмена");
        assert!(!set_locale("unknown"));
        assert_eq!(locale(), "zh-Hans");
        assert!(set_locale("en"));
        assert_eq!(tt("common.action.cancel"), "Cancel");
    }

    #[test]
    fn packs_cover_the_same_labels_and_preserve_placeholders() {
        assert!(!ENGLISH.is_empty());
        for catalog in [&*RUSSIAN, &*CHINESE] {
            assert!(ENGLISH.keys().eq(catalog.keys()));
            for (id, translation) in catalog {
                let source = &ENGLISH[id];
                assert!(!source.trim().is_empty(), "{id}");
                assert!(!translation.trim().is_empty(), "{id}");
                assert_eq!(placeholders(source), placeholders(translation), "{id}");
            }
        }
    }

    fn placeholders(message: &str) -> Vec<usize> {
        let mut indices: Vec<_> = message
            .split('{')
            .skip(1)
            .filter_map(|segment| segment.split_once('}')?.0.parse().ok())
            .collect();
        indices.sort_unstable();
        indices
    }
}
