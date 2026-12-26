use std::collections::HashMap;

pub(super) fn words(text: &str) -> Vec<String> {
    text.split(|c: char| c.is_whitespace() || c == ',')
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
        .collect()
}

pub(super) fn lines(map: &HashMap<String, String>, separator: &str) -> String {
    let mut entries: Vec<_> = map
        .iter()
        .map(|(key, value)| format!("{key}{separator}{value}"))
        .collect();
    entries.sort();
    entries.join("\n")
}

pub(super) fn pairs(text: &str, headers: bool) -> Option<HashMap<String, String>> {
    text.lines()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|line| {
            let (key, value) = if headers {
                line.split_once([':', '='])?
            } else {
                line.split_once('=')?
            };
            let key = key.trim();
            if key.is_empty() || key.contains(char::is_whitespace) {
                return None;
            }
            Some((
                key.to_owned(),
                if headers { value.trim_start() } else { value }.to_owned(),
            ))
        })
        .collect()
}

pub(super) fn timeout_ms(text: &str) -> Option<i64> {
    if text.trim().is_empty() {
        return Some(0);
    }
    let ms = (text.trim().parse::<f64>().ok()? * 1000.).round();
    (ms.is_finite() && ms >= 0. && ms < i64::MAX as f64).then_some(ms as i64)
}

pub(super) fn output_limit(text: &str) -> Option<i32> {
    if text.trim().is_empty() {
        return Some(0);
    }
    text.trim().parse().ok().filter(|v| *v >= 0)
}

pub(super) fn secret_name(name: &str) -> bool {
    name.starts_with(|c: char| c.is_ascii_alphabetic() || c == '_')
        && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn configuration_roundtrips_secret_references_and_opaque_equals() {
        let headers = "Authorization: Bearer ${secret:TOKEN}\nX-Test: a=b:c";
        assert_eq!(lines(&pairs(headers, true).unwrap(), ": "), headers);
        assert_eq!(pairs("QUERY=x=1", false).unwrap()["QUERY"], "x=1");
        assert!(pairs("not a key=12", false).is_none());
        assert!(pairs("Authorization", true).is_none());
        assert!(secret_name("_TOKEN2"));
        assert!(!secret_name("2TOKEN"));
        assert!(!secret_name("NAME=VALUE"));
    }
    #[test]
    fn limits_reject_nonfinite_negative_and_overflowing_values() {
        for value in ["-1", "NaN", "inf", "1e30"] {
            assert_eq!(timeout_ms(value), None);
            assert_eq!(output_limit(value), None);
        }
        assert_eq!(timeout_ms("0.125"), Some(125));
        assert_eq!(output_limit(""), Some(0));
        assert_eq!(words("a, b\tc"), ["a", "b", "c"]);
    }
}
