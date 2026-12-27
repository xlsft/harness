//! Resolve the profile language before constructing translated views or starting the worker.

use harness_locales::{SUPPORTED, set_locale};
use harness_platform::Preferences;

pub(super) fn init() {
    // A missing or damaged local preference must not prevent launching the desktop.
    let saved = Preferences::language()
        .and_then(|file| file.read::<String>())
        .unwrap_or_default();
    set_locale(resolve(saved.as_deref(), sys_locale::get_locales()));
}

fn resolve(saved: Option<&str>, system: impl IntoIterator<Item = String>) -> &'static str {
    if let Some(tag) = SUPPORTED.iter().find(|&&tag| Some(tag) == saved) {
        return tag;
    }
    for tag in system {
        let language = tag.split(['-', '_', '.', '@']).next().unwrap_or_default();
        if let Some(found) = SUPPORTED.iter().find(|tag| {
            tag.split('-')
                .next()
                .is_some_and(|name| name.eq_ignore_ascii_case(language))
        }) {
            return found;
        }
    }
    SUPPORTED[0]
}

#[cfg(test)]
mod tests {
    use super::resolve;

    #[test]
    fn supported_profile_choice_overrides_system_language_order() {
        assert_eq!(resolve(Some("ru"), ["en-US".into()]), "ru");
        assert_eq!(
            resolve(Some("invalid"), ["fr".into(), "RU_ru.UTF-8".into()]),
            "ru"
        );
        assert_eq!(resolve(None, ["zh-Hans-CN".into(), "en".into()]), "zh-Hans");
        assert_eq!(resolve(None, ["de-DE".into()]), "en");
        assert_eq!(resolve(None, []), "en");
    }
}
