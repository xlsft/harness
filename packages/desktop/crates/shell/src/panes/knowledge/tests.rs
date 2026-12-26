use super::*;

fn source(id: &str) -> KnowledgeSource {
    KnowledgeSource {
        r#ref: Some(KnowledgeSourceRef {
            id: id.into(),
            ..Default::default()
        }),
        ..Default::default()
    }
}

#[test]
fn missing_sources_reset_the_path_and_stop_when_none_remain() {
    let mut location = Location::default();
    location.select("tracker".into());
    location.path.push(KnowledgeDocument {
        id: "conn:tracker:topic:child".into(),
        ..Default::default()
    });
    assert_eq!(location.request().unwrap().parent_id, "topic:child");
    assert!(location.reconcile(&[source("personal")], location.revision));
    let request = location.request().unwrap();
    assert_eq!(request.source_id, "personal");
    assert!(request.parent_id.is_empty());
    assert!(location.reconcile(&[], location.revision));
    assert!(location.request().is_none());
}

#[test]
fn navigation_during_refresh_does_not_request_the_same_folder_again() {
    let mut location = Location::default();
    let before = location.revision;
    location.select("tracker".into());
    assert!(!location.reconcile(&[source("personal"), source("tracker")], before));
    assert_eq!(location.source, "tracker");
}
