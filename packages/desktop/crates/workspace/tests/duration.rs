use harness_locales::set_locale;
use harness_workspace::duration;

#[test]
fn compact_durations_use_the_active_locale_across_rounding_boundaries() {
    for (locale, seconds, minutes, hours) in [
        ("en", "59s", "1m 00s", "1h 0m"),
        ("ru", "59 с", "1 мин 00 с", "1 ч 0 мин"),
        ("zh-Hans", "59 秒", "1 分钟 00 秒", "1 小时 0 分钟"),
    ] {
        assert!(set_locale(locale));
        assert_eq!(duration::elapsed(59_499), seconds);
        assert_eq!(duration::elapsed(59_500), minutes);
        assert_eq!(duration::elapsed(3_599_500), hours);
    }
}
