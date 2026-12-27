//! File-size labels used by the library and the transcript.

/// Precision for files smaller than ten kilobytes.
#[derive(Clone, Copy)]
pub enum Precision {
    /// Round to the nearest whole kilobyte.
    Compact,
    /// Display one decimal below ten kilobytes.
    Detailed,
}

impl Precision {
    /// Format a file size in binary units with the same rounding as the web client.
    pub fn format(self, bytes: u64) -> String {
        const KB: u64 = 1024;
        const MB: u64 = KB * KB;
        if bytes < KB {
            return format!("{bytes} B");
        }
        if bytes < MB && (bytes >= 10 * KB || matches!(self, Self::Compact)) {
            return format!("{} KB", (bytes + KB / 2) / KB);
        }
        let (unit, suffix) = if bytes < MB { (KB, "KB") } else { (MB, "MB") };
        let tenths = (u128::from(bytes) * 10 + u128::from(unit / 2)) / u128::from(unit);
        format!("{}.{} {suffix}", tenths / 10, tenths % 10)
    }
}

#[cfg(test)]
mod tests {
    use super::Precision::*;

    #[test]
    fn fractional_kilobytes_are_reserved_for_small_library_files() {
        assert_eq!(Compact.format(1536), "2 KB");
        assert_eq!(Detailed.format(1536), "1.5 KB");
        assert_eq!(Detailed.format(1280), "1.3 KB");
        for variant in [Compact, Detailed] {
            assert_eq!(variant.format(1023), "1023 B");
            assert_eq!(variant.format(10 * 1024), "10 KB");
            assert_eq!(variant.format(1 << 20), "1.0 MB");
            assert_eq!(variant.format(5 << 18), "1.3 MB");
        }
    }
}
