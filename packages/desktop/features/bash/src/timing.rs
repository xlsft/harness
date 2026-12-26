use harness_locales::format_tt;
use harness_workspace::duration::{self, minutes, seconds};

/// Show the requested timeout in whole seconds, omitting an empty remainder.
pub(super) fn limit(ms: u64) -> String {
    let rounded = ms.saturating_add(500) / 1000;
    if rounded < 60 {
        return seconds(rounded);
    }
    let whole = minutes(rounded / 60);
    if rounded.is_multiple_of(60) {
        return whole;
    }
    format!("{whole} {}", seconds(rounded % 60))
}

/// Show observed timings with the precision used in the legacy tool rows.
pub(super) fn elapsed(ms: u64) -> String {
    if ms < 1000 && (ms == 0 || !ms.is_multiple_of(100)) {
        return format_tt("common.duration.millisecondsShort", &[&ms]);
    }
    if ms < 60_000 {
        return seconds(format_args!("{:.1}", ms as f64 / 1000.));
    }
    duration::elapsed(ms)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn limit_rounds_seconds_but_elapsed_preserves_visible_precision() {
        assert_eq!(limit(59_500), "1m");
        assert_eq!(elapsed(0), "0ms");
        assert_eq!(elapsed(400), "0.4s");
        assert_eq!(elapsed(999), "999ms");
        assert_eq!(elapsed(1_000), "1.0s");
        assert_eq!(elapsed(60_000), "1m 00s");
        assert_eq!(elapsed(3_660_000), "1h 1m");
    }
}
