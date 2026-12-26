use url::Url;

/// Accept absolute HTTP(S) browser destinations without embedded credentials.
pub fn browser_address(address: &str) -> bool {
    browser_url(address).is_some()
}

fn browser_url(address: &str) -> Option<Url> {
    // Reject text a permissive URL parser could silently rewrite before handing it to the OS.
    if address
        .chars()
        .any(|c| c == '\\' || c.is_control() || c.is_whitespace())
    {
        return None;
    }
    let (scheme, rest) = address.split_once("://")?;
    let authority = rest.split(['/', '?', '#']).next().unwrap_or_default();
    if authority.is_empty() || authority.contains('@') {
        return None;
    }
    Url::parse(address).ok().filter(|url| {
        matches!(url.scheme(), "http" | "https")
            && scheme.eq_ignore_ascii_case(url.scheme())
            && url.has_host()
            && url.username().is_empty()
            && url.password().is_none()
    })
}

/// Append presentation tokens only to an authorized page at the expected origin.
/// Preserve the exact launch query and leave pre-existing fragments untouched.
pub fn themed_page_url(
    mut address: String,
    trusted_page: &str,
    tokens: impl IntoIterator<Item = (&'static str, String)>,
) -> Option<String> {
    let url = browser_url(&address)?;
    if url.fragment().is_none()
        && browser_url(trusted_page).is_some_and(|page| page.origin() == url.origin())
    {
        address.push_str("#harness-theme=");
        address.push_str(
            &url::form_urlencoded::Serializer::new(String::new())
                .extend_pairs(tokens)
                .finish(),
        );
    }
    Some(address)
}

#[cfg(test)]
mod tests {
    use super::{browser_address, themed_page_url};

    #[test]
    fn style_fragments_preserve_launch_bytes_and_require_the_expected_origin() {
        let page = "https://example.org/artifact/report?launch=%2fA%2BB";
        let render = |address: &str, base: &str| {
            themed_page_url(address.into(), base, [("accent", "#012345".to_owned())])
        };
        assert_eq!(
            render(page, "https://example.org:443").unwrap(),
            format!("{page}#harness-theme=accent=%23012345")
        );
        for base in [
            "",
            "https://example.org.evil",
            "http://example.org",
            "https://example.org:8443",
            "https://u@example.org",
        ] {
            assert_eq!(render(page, base).as_deref(), Some(page));
        }
        let existing = "https://example.org/artifact/report#keep";
        assert_eq!(render(existing, page).as_deref(), Some(existing));
        assert!(render("file:///tmp/page", page).is_none());
    }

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
