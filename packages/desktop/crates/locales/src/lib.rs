//! Desktop copy uses the same English keys and positional substitutions as the web client.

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
static RUSSIAN: LazyLock<Catalog> = LazyLock::new(|| {
    catalog(
        include_str!(concat!(env!("OUT_DIR"), "/ru.json")),
        include_str!("ru.json"),
    )
});
static CHINESE: LazyLock<Catalog> = LazyLock::new(|| {
    catalog(
        include_str!(concat!(env!("OUT_DIR"), "/zh-Hans.json")),
        include_str!("zh-Hans.json"),
    )
});

fn catalog(web: &str, native: &str) -> Catalog {
    let mut messages: Catalog = serde_json::from_str(native).expect("validated desktop catalog");
    messages.extend(serde_json::from_str::<Catalog>(web).expect("validated web catalog"));
    messages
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

/// Translate a static English label, keeping its original value for missing keys.
pub fn tt(key: &'static str) -> &'static str {
    // Previously rendered labels can outlive a language switch.
    let catalog = match locale() {
        "ru" => &RUSSIAN,
        "zh-Hans" => &CHINESE,
        _ => return key,
    };
    catalog.get(key).map_or(key, String::as_str)
}

/// Translate a message, replacing positional placeholders once in translated order.
/// Placeholders with missing values remain visible.
pub fn format_tt(key: &'static str, values: &[&dyn Display]) -> String {
    let message = tt(key);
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
    fn missing_keys_and_values_preserve_the_source() {
        assert_eq!(tt("Untranslated"), "Untranslated");
        assert_eq!(
            format_tt("{1} {0} {1} {2} {key}", &[&"{1}", &42]),
            "42 {1} 42 {2} {key}"
        );
    }

    #[test]
    fn switching_changes_new_lookups_and_preserves_existing_labels() {
        assert_eq!(locale(), "en");
        assert!(set_locale("ru"));
        let old = tt("Cancel");
        assert_eq!(old, "Отмена");
        assert!(set_locale("zh-Hans"));
        assert_eq!(tt("Cancel"), "取消");
        assert_eq!(old, "Отмена");
        assert!(!set_locale("unknown"));
        assert_eq!(locale(), "zh-Hans");
        assert!(set_locale("en"));
        assert_eq!(tt("Cancel"), "Cancel");
    }

    #[test]
    fn packs_cover_the_same_labels_and_preserve_placeholders() {
        let ru = &*RUSSIAN;
        let zh = &*CHINESE;
        assert!(ru.keys().eq(zh.keys()));
        assert!(!ru.is_empty());
        for (key, translation) in ru.iter().chain(zh) {
            assert!(!translation.trim().is_empty(), "{key}");
            assert_eq!(placeholders(key), placeholders(translation), "{key}");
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
