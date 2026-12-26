use super::{Scope, Target, results::Results};
use harness_session::Catalog;
use harness_wire::harness::agent::v1::SessionInfo;

#[test]
fn scope_prefixes_are_case_insensitive_and_only_consume_a_whole_token() {
    assert_eq!(
        Scope::parse(" @CODE  src/lib "),
        (Some(Scope::Code), "src/lib")
    );
    assert_eq!(Scope::parse("@all read"), (None, "@all read"));
    assert_eq!(Scope::parse("@codebase"), (None, "@codebase"));
}

#[test]
fn scope_and_query_determine_the_legacy_limits() {
    assert_eq!(Scope::All.limit(Scope::Code, "a"), Some(6));
    assert_eq!(Scope::All.limit(Scope::Sessions, "a"), None);
    assert_eq!(Scope::All.limit(Scope::Sessions, "🔎"), Some(8));
    assert_eq!(Scope::All.limit(Scope::Artifacts, "ab"), Some(4));
    assert_eq!(Scope::Artifacts.limit(Scope::Artifacts, ""), Some(50));
    assert_eq!(Scope::Projects.limit(Scope::Sessions, "test"), None);
}

#[test]
fn local_selection_skips_headers_wraps_and_preserves_attention_priority() {
    let sessions = Catalog::new(vec![
        SessionInfo {
            id: "recent".into(),
            title: "Harness".into(),
            cwd: "/work/plan".into(),
            ..Default::default()
        },
        SessionInfo {
            id: "waiting".into(),
            unread: true,
            ..Default::default()
        },
    ]);
    let mut rows = Results::default();
    rows.local(&sessions, Scope::All, "");
    let initial = rows.active(None).unwrap();
    let waiting = Target::Session("waiting".into());
    assert_eq!(rows.0[initial].target(), Some(&waiting));
    let next = rows.step(Some(&waiting), true).unwrap();
    assert_eq!(
        rows.0[next].target(),
        Some(&Target::Session("recent".into()))
    );
    assert_eq!(rows.step(Some(&waiting), false), Some(next));
    assert_eq!(rows.step(rows.0[next].target(), true), Some(initial));
    let mut filtered = Results::default();
    filtered.local(&sessions, Scope::Sessions, "hrnspln");
    assert_eq!(filtered.0.len(), 2);
    assert_eq!(
        filtered.0[1].target(),
        Some(&Target::Session("recent".into()))
    );
}
