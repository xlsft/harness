use harness_locales::format_tt;

fn seconds(value: impl std::fmt::Display) -> String {
    format_tt("{0}s", &[&value])
}

fn minutes(value: u64) -> String {
    format_tt("{0}m", &[&value])
}

/// Show observed timings with the precision used in the legacy tool rows.
pub(super) fn elapsed(ms: u64) -> String {
    if ms < 1000 && (ms == 0 || !ms.is_multiple_of(100)) {
        return format_tt("{0}ms", &[&ms]);
    }
    if ms < 60_000 {
        return seconds(format_args!("{:.1}", ms as f64 / 1000.));
    }
    let rounded = ms.saturating_add(500) / 1000;
    if rounded < 3600 {
        return format!(
            "{} {}",
            minutes(rounded / 60),
            seconds(format_args!("{:02}", rounded % 60))
        );
    }
    format!(
        "{} {}",
        format_tt("{0}h", &[&(rounded / 3600)]),
        minutes(rounded / 60 % 60)
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn elapsed_preserves_visible_precision() {
        assert_eq!(elapsed(0), "0ms");
        assert_eq!(elapsed(400), "0.4s");
        assert_eq!(elapsed(999), "999ms");
        assert_eq!(elapsed(1_000), "1.0s");
        assert_eq!(elapsed(60_000), "1m 00s");
        assert_eq!(elapsed(3_660_000), "1h 1m");
    }
}
