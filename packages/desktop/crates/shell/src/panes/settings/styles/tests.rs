use super::catalog::{Catalog, request};
use harness_wire::harness::{
    common::v1::Scope,
    sync::v1::{Document, DocumentKind, Tombstone, change::Change},
};

fn style(key: &str, scope: Scope) -> Document {
    Document {
        id: format!("{scope:?}/{key}"),
        kind: DocumentKind::OutputStyle as i32,
        key: key.into(),
        scope: scope as i32,
        content: "Use bullet points".into(),
        version: 17,
        ..Default::default()
    }
}

#[test]
fn presets_obey_scope_ignore_other_document_kinds_and_reserve_name_variants() {
    let mut catalog = Catalog::default();
    for (key, scope) in [
        ("Plain", Scope::User),
        ("Team", Scope::Org),
        ("Project", Scope::Project),
    ] {
        catalog.apply(Change::Document(style(key, scope)));
    }
    assert_eq!(catalog.styles(Scope::User).count(), 2);
    assert_eq!(catalog.styles(Scope::Org).next().unwrap().key, "Team");
    for key in ["", " default ", "LEARNING", "plAin", " team "] {
        assert!(!catalog.unique(key));
    }
    assert!(!catalog.unique(&"🌍".repeat(101)));
    assert!(catalog.unique("Novel"));
    catalog.apply(Change::Tombstone(Tombstone {
        id: style("Team", Scope::Org).id,
        ..Default::default()
    }));
    assert!(catalog.unique("Team"));
}

#[test]
fn settings_patch_keeps_roles_concurrency_token_and_unknown_json_fields() {
    let mut catalog = Catalog::default();
    let mut document = style("user", Scope::Org);
    document.kind = DocumentKind::Settings as i32;
    document.content =
        r#"{"transcriptView":"focus","nested":[null,true],"outputStyle":"TEAM"}"#.into();
    document.version = 9_007_199_254_740_993;
    document.target_roles = vec!["role_QA".into()];
    catalog.apply(Change::Document(document.clone()));
    assert!(catalog.in_use("Team"));
    let patch = catalog.set_default(Scope::Org, "concise").unwrap();
    assert_eq!(patch.base_version, Some(document.version));
    assert_eq!(patch.target_roles, document.target_roles);
    let value: serde_json::Value = serde_json::from_str(&patch.content).unwrap();
    assert_eq!(value["transcriptView"], "focus");
    assert_eq!(value["nested"], serde_json::json!([null, true]));
    assert_eq!(value["outputStyle"], "concise");
    assert_eq!(catalog.selected(Scope::Org).unwrap(), "TEAM");
    assert_eq!(catalog.set_default(Scope::User, "").unwrap().content, "{}");
    document.content = "broken".into();
    catalog.apply(Change::Document(document));
    assert!(catalog.in_use("Unknown"));
    assert!(catalog.set_default(Scope::Org, "concise").is_err());
}

#[test]
fn creation_is_conditional_and_edits_preserve_audience_and_whitespace() {
    let mut doc = style("Team", Scope::Org);
    doc.target_roles = vec!["role_QA".into()];
    let put = |original| {
        request(
            original,
            Scope::Org,
            DocumentKind::OutputStyle,
            &doc.key,
            " rules\n".into(),
        )
    };
    assert_eq!(put(None).base_version, Some(0));
    let edit = put(Some(&doc));
    assert_eq!(edit.base_version, Some(17));
    assert_eq!(edit.content, " rules\n");
    assert_eq!(edit.target_roles, doc.target_roles);
    assert_eq!(edit.r#ref.unwrap().scope(), Scope::Org);
}
