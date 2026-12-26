//! Validate `harness://` navigation and hold startup and live links for the signed-in UI.
//! A prompt stays in the composer until the user sends it. Focus-only links foreground
//! the current window without changing the active session or dialog.

mod browser;
pub use browser::{browser_address, themed_page_url};

use std::path::{Component, Path, Prefix, is_separator};
use std::sync::Mutex;

use serde::Serialize;

/// Reject prompts beyond this character limit without truncating them.
const MAX_PROMPT: usize = 8000;
const MAX_LINK: usize = 32 * 1024;
const MAX_QUEUE: usize = 16;

/// Settings sections available through external links.
const SECTIONS: &[&str] = &[
    "account",
    "usage",
    "appearance",
    "sessions",
    "sandbox",
    "hooks",
    "memory",
    "codehosts",
    "import",
    "models",
    "classifiers",
    "search",
    "speech",
    "computer",
    "ssh",
    "users",
    "ldap",
    "sso",
    "provisioning",
    "audit",
    "policy",
    "about",
];

/// An accepted navigation request. Any included prompt is an unsent draft.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum DeepLink {
    Session {
        id: String,
        prompt: String,
    },
    /// An empty folder with `folder_dropped` set means the supplied directory was rejected.
    New {
        prompt: String,
        folder: String,
        folder_dropped: bool,
    },
    Settings {
        section: String,
    },
}

/// Pending desktop navigation, shared by the URL handler and the signed-in UI.
#[derive(Default)]
pub struct Links(Mutex<Vec<DeepLink>>);

/// Work for the window owner after accepting a batch of URLs.
#[derive(Debug, Default, PartialEq, Eq)]
#[must_use]
pub struct Delivery {
    /// Notify the UI that new navigation requests are available.
    pub queued: bool,
    /// Foreground the window even when no navigation was requested.
    pub focus: bool,
}

impl Links {
    /// Validate incoming URLs and retain the first requests that fit in the queue.
    /// The host supplies the directory check for new-session links.
    pub fn receive(
        &self,
        urls: impl IntoIterator<Item = impl AsRef<str>>,
        is_dir: impl Fn(&Path) -> bool,
    ) -> Delivery {
        let mut queue = self.0.lock().unwrap();
        let mut delivery = Delivery::default();
        for url in urls {
            let url = url.as_ref();
            if is_focus_link(url) {
                delivery.focus = true;
                continue;
            }
            if queue.len() == MAX_QUEUE {
                continue;
            }
            if let Some(link) = parse(url, &is_dir) {
                queue.push(link);
                delivery.queued = true;
                delivery.focus = true;
            }
        }
        delivery
    }

    /// Drain all pending requests in arrival order once navigation is ready.
    pub fn take(&self) -> Vec<DeepLink> {
        std::mem::take(&mut *self.0.lock().unwrap())
    }
}

/// Reject a navigation request if any parameter other than its folder is invalid.
fn parse(raw: &str, is_dir: impl Fn(&Path) -> bool) -> Option<DeepLink> {
    if raw.len() > MAX_LINK {
        return None;
    }
    let rest = raw.strip_prefix("harness://")?;
    let (path, query) = match rest.split_once('?') {
        Some((p, q)) => (p, q),
        None => (rest, ""),
    };
    if path.contains('#') || query.contains('#') {
        return None;
    }
    let path = path.trim_end_matches('/');
    let params = parse_query(query)?;
    let (head, tail) = match path.split_once('/') {
        Some((h, t)) => (h, Some(t)),
        None => (path, None),
    };
    match (head, tail) {
        ("session", Some(id)) => {
            let id = percent_decode(id)?;
            let prompt = match params.as_slice() {
                [] => String::new(),
                [(key, value)] if key == "prompt" && valid_prompt(value) => value.clone(),
                _ => return None,
            };
            valid_id(&id).then_some(DeepLink::Session { id, prompt })
        }
        ("settings", Some(section)) if params.is_empty() => {
            SECTIONS.contains(&section).then(|| DeepLink::Settings {
                section: section.to_string(),
            })
        }
        ("new", None) => {
            let mut prompt = None;
            let mut folder = None;
            for (k, v) in params {
                match k.as_str() {
                    "prompt" if prompt.is_none() => prompt = Some(v),
                    "folder" | "cwd" if folder.is_none() => folder = Some(v),
                    // An unknown or repeated parameter: refuse rather than guess what the link meant.
                    _ => return None,
                }
            }
            let prompt = prompt.unwrap_or_default();
            if !valid_prompt(&prompt) {
                return None;
            }
            let mut folder = folder.unwrap_or_default();
            let mut folder_dropped = false;
            if !folder.is_empty() && !valid_folder(&folder, &is_dir) {
                folder.clear();
                folder_dropped = true;
            }
            Some(DeepLink::New {
                prompt,
                folder,
                folder_dropped,
            })
        }
        _ => None,
    }
}

fn valid_prompt(prompt: &str) -> bool {
    prompt.chars().count() <= MAX_PROMPT
        && !prompt
            .chars()
            .any(|c| c.is_control() && c != '\n' && c != '\t')
}

fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// An absolute, plain path (no `.` or `..`, no control characters) to a directory that exists.
fn valid_folder(folder: &str, is_dir: &impl Fn(&Path) -> bool) -> bool {
    let p = Path::new(folder);
    if !p.is_absolute() || folder.chars().any(char::is_control) || folder.len() > 4096 {
        return false;
    }
    // Never probe a network share or device in response to an external URL.
    if folder.starts_with("//")
        || matches!(p.components().next(), Some(Component::Prefix(prefix)) if !matches!(prefix.kind(), Prefix::Disk(_)))
    {
        return false;
    }
    // Path::components normalizes interior "." segments away.
    if folder.split(is_separator).any(|s| s == "." || s == "..") {
        return false;
    }
    is_dir(p)
}

fn parse_query(q: &str) -> Option<Vec<(String, String)>> {
    let mut out = Vec::new();
    for pair in q.split('&').filter(|s| !s.is_empty()) {
        let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
        out.push((
            percent_decode(&k.replace('+', " "))?,
            percent_decode(&v.replace('+', " "))?,
        ));
    }
    Some(out)
}

/// Reject malformed percent escapes and invalid UTF-8.
fn percent_decode(s: &str) -> Option<String> {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' {
            let hex = s.get(i + 1..i + 3)?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

// OAuth returns must not navigate away from the in-flight subscription dialog.
fn is_focus_link(url: &str) -> bool {
    matches!(url, "harness://focus" | "harness://focus/")
}

#[cfg(test)]
mod tests {
    use super::*;

    const HOME: &str = if cfg!(windows) {
        "C:/Users/ada"
    } else {
        "/Users/ada"
    };

    fn dirs(p: &Path) -> bool {
        p == Path::new(HOME).join("code") || p == Path::new(HOME).join("my project")
    }

    fn new(prompt: &str, folder: &str, dropped: bool) -> Option<DeepLink> {
        Some(DeepLink::New {
            prompt: prompt.into(),
            folder: folder.into(),
            folder_dropped: dropped,
        })
    }

    #[test]
    fn startup_drafts_wait_for_the_navigation_consumer() {
        let links = Links::default();
        let startup = links.receive(["harness://session/abc?prompt=review+this"], dirs);
        assert!(startup.queued && startup.focus);
        let focus = links.receive(["harness://focus"], dirs);
        assert!(focus.focus && !focus.queued);
        let invalid = links.receive(["harness://new?prompt=x&autosend=true"], dirs);
        assert_eq!(invalid, Delivery::default());
        let live = links.receive(["harness://new?prompt=second"], dirs);
        assert!(live.queued && live.focus);
        assert_eq!(
            links.take(),
            vec![
                DeepLink::Session {
                    id: "abc".into(),
                    prompt: "review this".into()
                },
                DeepLink::New {
                    prompt: "second".into(),
                    folder: String::new(),
                    folder_dropped: false
                },
            ]
        );
        assert!(links.take().is_empty());
    }

    #[test]
    fn a_full_queue_preserves_the_oldest_links_and_still_accepts_focus() {
        let links = Links::default();
        let batch = (0..=MAX_QUEUE).map(|id| format!("harness://session/{id}"));
        assert!(links.receive(batch, dirs).queued);
        let overflow = links.receive(["harness://new"], dirs);
        assert_eq!(overflow, Delivery::default());
        let focus = links.receive(["harness://focus/"], dirs);
        assert!(focus.focus && !focus.queued);
        let pending = links.take();
        assert_eq!(pending.len(), MAX_QUEUE);
        for (index, link) in pending.into_iter().enumerate() {
            assert_eq!(
                link,
                DeepLink::Session {
                    id: index.to_string(),
                    prompt: String::new()
                }
            );
        }
        assert!(links.receive(["harness://new"], dirs).queued);
    }

    #[test]
    fn focus_only() {
        for url in ["harness://focus", "harness://focus/"] {
            assert!(is_focus_link(url));
            assert_eq!(parse(url, dirs), None);
        }
        for url in [
            "harness://focus?code=test",
            "harness://focus#token",
            "harness://focus/path",
            "https://focus",
        ] {
            assert!(!is_focus_link(url));
        }
    }

    #[test]
    fn sessions() {
        assert_eq!(
            parse("harness://session/0b9f-AB_12", dirs),
            Some(DeepLink::Session {
                id: "0b9f-AB_12".into(),
                prompt: String::new()
            })
        );
        assert_eq!(
            parse("harness://session/abc/", dirs),
            Some(DeepLink::Session {
                id: "abc".into(),
                prompt: String::new()
            })
        );
        assert_eq!(
            parse("harness://session/abc?prompt=%3E%20v2%0A", dirs),
            Some(DeepLink::Session {
                id: "abc".into(),
                prompt: "> v2\n".into()
            })
        );
        for bad in [
            "harness://session/abc?prompt=a&prompt=b",
            "harness://session/abc?prompt=x&autosend=true",
            "harness://session/abc?prompt=bad%00",
            "harness://session/",
            "harness://session/a/b",
            "harness://session/..%2Fx",
            "harness://session/a%20b",
            "harness://session/abc?run=1",
            "harness://session/abc#x",
            "https://session/abc",
            "harness:session/abc",
        ] {
            assert_eq!(parse(bad, dirs), None, "{bad}");
        }
        assert_eq!(
            parse(&format!("harness://session/{}", "a".repeat(129)), dirs),
            None
        );
    }

    #[test]
    fn reject_duplicate_parameters_even_when_the_first_value_is_empty() {
        for query in [
            "prompt=&prompt=second",
            "prompt&prompt=",
            "folder=&folder=/dir",
            "cwd=&cwd=/dir",
            "folder=&cwd=/dir",
            "cwd&%66older=/dir",
        ] {
            assert_eq!(
                parse(&format!("harness://new?{query}"), |_| panic!(
                    "unexpected folder lookup"
                )),
                None,
                "{query}"
            );
        }
        assert_eq!(
            parse("harness://new?prompt=&cwd=", dirs),
            new("", "", false)
        );
    }

    #[test]
    fn reject_network_device_and_dot_paths_before_checking_the_filesystem() {
        for folder in [
            "//host/share",
            "%5C%5Chost%5Cshare",
            r"\\.\pipe\harness",
            r"\\%3F\C:\code",
            r"\\%3F\UNC\host\share",
            r"C:\Users\ada\.\code",
            r"C:\Users/ada\%2e%2e/code",
            "/Users/ada/%2e/code",
            "/Users/ada/../code",
        ] {
            assert_eq!(
                parse(
                    &format!("harness://new?prompt=x&folder={folder}"),
                    |_| panic!("unexpected folder lookup")
                ),
                new("x", "", true),
                "{folder}"
            );
        }
    }

    #[test]
    fn drafts() {
        assert_eq!(parse("harness://new", dirs), new("", "", false));
        assert_eq!(
            parse(
                &format!("harness://new?prompt=fix%20the%20tests%0Aplease&folder={HOME}%2Fcode"),
                dirs
            ),
            new("fix the tests\nplease", &format!("{HOME}/code"), false)
        );
        assert_eq!(
            parse(
                &format!("harness://new?folder={HOME}/my+project&prompt=hi"),
                dirs
            ),
            new("hi", &format!("{HOME}/my project"), false)
        );
        // A folder that isn't a plain absolute path to a directory is dropped, and the UI says so.
        for folder in [
            "relative/dir",
            "/Users/ada/code/../..",
            "/Users/ada/./code",
            "/nope",
            "/Users/ada/code%00",
        ] {
            assert_eq!(
                parse(&format!("harness://new?prompt=x&folder={folder}"), dirs),
                new("x", "", true),
                "{folder}"
            );
        }
        for bad in [
            "harness://new?prompt=a&prompt=b",
            "harness://new?prompt=a&run=1",
            "harness://new?prompt=a&autosend=true",
            "harness://new?prompt=%ZZ",
            "harness://new?prompt=%FF",
            "harness://new?prompt=ring%07",
            "harness://new/extra",
        ] {
            assert_eq!(parse(bad, dirs), None, "{bad}");
        }
        assert!(
            parse(
                &format!("harness://new?prompt={}", "a".repeat(MAX_PROMPT)),
                dirs
            )
            .is_some()
        );
        assert_eq!(
            parse(
                &format!("harness://new?prompt={}", "a".repeat(MAX_PROMPT + 1)),
                dirs
            ),
            None
        );
    }

    #[test]
    fn settings() {
        assert_eq!(
            parse("harness://settings/about", dirs),
            Some(DeepLink::Settings {
                section: "about".into()
            })
        );
        assert_eq!(
            parse("harness://settings/models/", dirs),
            Some(DeepLink::Settings {
                section: "models".into()
            })
        );
        for bad in [
            "harness://settings",
            "harness://settings/",
            "harness://settings/nope",
            "harness://settings/about/x",
            "harness://settings/about?x=1",
        ] {
            assert_eq!(parse(bad, dirs), None, "{bad}");
        }
    }

    #[test]
    fn json_for_the_ui() {
        let v = serde_json::to_value(DeepLink::New {
            prompt: "p".into(),
            folder: "/f".into(),
            folder_dropped: false,
        })
        .unwrap();
        assert_eq!(
            v,
            serde_json::json!({"kind": "new", "prompt": "p", "folder": "/f", "folder_dropped": false})
        );
    }
}
