//! Desktop copy uses the same English keys and positional substitutions as the web client.

use std::{
    collections::BTreeMap,
    fmt::{Display, Write},
    sync::OnceLock,
};

type Catalog = BTreeMap<String, String>;

static ACTIVE: OnceLock<Catalog> = OnceLock::new();

fn catalog(tag: &str) -> Option<Catalog> {
    let json = match tag {
        "en" => return Some(Catalog::new()),
        "ru" => include_str!("ru.json"),
        "zh-Hans" => include_str!("zh-Hans.json"),
        _ => return None,
    };
    Some(serde_json::from_str(json).expect("validated desktop translation catalog"))
}

/// Set the app language once before building windows. Returns false for unsupported
/// tags or an already initialized language. English works without initialization.
pub fn set_locale(tag: &str) -> bool {
    catalog(tag).is_some_and(|pack| ACTIVE.set(pack).is_ok())
}

/// Translate a static English label, keeping its original value for missing keys.
pub fn tt(key: &'static str) -> &'static str {
    ACTIVE
        .get()
        .and_then(|pack| pack.get(key))
        .map_or(key, String::as_str)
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
    fn packs_cover_the_same_labels_and_preserve_placeholders() {
        let ru = catalog("ru").unwrap();
        let zh = catalog("zh-Hans").unwrap();
        assert!(ru.keys().eq(zh.keys()));
        assert!(!ru.is_empty());
        assert!(catalog("unknown").is_none());
        for (key, translation) in ru.iter().chain(&zh) {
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
