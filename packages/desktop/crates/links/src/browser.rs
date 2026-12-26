use url::Url;

/// Accept absolute HTTP(S) browser destinations without embedded credentials.
pub fn browser_address(address: &str) -> bool {
    // Reject text a permissive URL parser could silently rewrite before handing it to the OS.
    if address
        .chars()
        .any(|c| c == '\\' || c.is_control() || c.is_whitespace())
    {
        return false;
    }
    let Some((scheme, rest)) = address.split_once("://") else {
        return false;
    };
    let authority = rest.split(['/', '?', '#']).next().unwrap_or_default();
    if authority.is_empty() || authority.contains('@') {
        return false;
    }
    Url::parse(address).is_ok_and(|url| {
        matches!(url.scheme(), "http" | "https")
            && scheme.eq_ignore_ascii_case(url.scheme())
            && url.has_host()
            && url.username().is_empty()
            && url.password().is_none()
    })
}

#[cfg(test)]
mod tests {
    use super::browser_address;

    #[test]
    fn accepts_web_navigation_including_loopback_and_escaped_callback_urls() {
        for address in [
            "https://example.com/redirect?to=https%3A%2F%2Fhost&user=a@b",
            "http://localhost:8080/artifacts",
            "HTTPS://[::1]/@handle",
        ] {
            assert!(browser_address(address), "{address}");
        }
    }

    #[test]
    fn rejects_ambiguous_or_non_web_destinations() {
        for address in [
            "file:///tmp/x",
            "javascript:alert(1)",
            "harness://new",
            "http:host",
            "http:host://other",
            "https:///host",
            "https://@host",
            "https://user:pass@host",
            "https://host:65536",
            "http://[::1",
            "https://a\\b",
            "https://a\n.example",
            "https://a.example/path ",
        ] {
            assert!(!browser_address(address), "{address}");
        }
    }
}
