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

#[test]
fn editable_flags_cannot_make_provider_articles_writable() {
    use harness_wire::harness::library::v1::KnowledgeSourceKind;
    let mut doc = KnowledgeDocument {
        id: "kb_read".into(),
        editable: false,
        ..Default::default()
    };
    assert!(!draft::editable(&doc));
    doc.editable = true;
    assert!(draft::editable(&doc));
    doc.source = Some(KnowledgeSourceRef {
        kind: KnowledgeSourceKind::Provider.into(),
        ..Default::default()
    });
    assert!(!draft::editable(&doc));
    doc.source = None;
    doc.id = "conn:site:article".into();
    assert!(!draft::editable(&doc));
}

#[test]
fn personal_creation_does_not_inherit_read_only_organization_or_tracker_scope() {
    use harness_wire::harness::{common::v1::Scope, library::v1::KnowledgeSourceKind};
    let mut sources = vec![source("user"), source("org"), source("site")];
    for (i, source) in sources.iter_mut().enumerate() {
        let info = source.r#ref.as_mut().unwrap();
        info.kind = if i == 2 {
            KnowledgeSourceKind::Provider
        } else {
            KnowledgeSourceKind::Internal
        } as i32;
        info.scope = if i == 0 { Scope::User } else { Scope::Org } as i32;
        source.writable = i != 1;
    }
    assert_eq!(draft::scopes(&sources), [Scope::User]);
    sources[1].writable = true;
    assert_eq!(draft::scopes(&sources), [Scope::User, Scope::Org]);
    assert_eq!(draft::default_scope(&sources, "site"), Some(Scope::User));
    assert_eq!(draft::default_scope(&sources, "org"), Some(Scope::Org));
    sources[0].writable = false;
    assert_eq!(draft::default_scope(&sources, "site"), None);
}

#[gpui::test]
fn confirmed_deletion_and_explicit_empty_content_are_distinct_updates(
    cx: &mut gpui::TestAppContext,
) {
    use harness_wire::harness::common::v1::Scope;
    cx.update(harness_input::init);
    let (_input, cx) = cx.add_window_view(|window, cx| TextInput::single_line("", window, cx));
    cx.update(|window,cx|{
        let response=ReadKnowledgeResponse{document:Some(KnowledgeDocument{id:"kb_doc".into(),editable:true,title:"Example".into(),..Default::default()}),content:"Initial".into()};
        let mut state=draft::Draft::new(Scope::User,Some(response),window,cx);
        state.body.update(cx,|field,cx|field.set_value("",window,cx));
        assert!(state.dirty(cx));
        let Some(draft::Write::Update(request))=state.request(false,&[],cx) else {panic!("expected a document update");};
        assert_eq!(request.id,"kb_doc");
        assert_eq!(request.content.as_deref(),Some(""));
        assert!(state.request(true,&[],cx).is_none());
        state.confirming=true;
        assert!(matches!(state.request(true,&[],cx),Some(draft::Write::Delete(request)) if request.id=="kb_doc"));
        let mut new=draft::Draft::new(Scope::Org,None,window,cx);
        new.confirming=true;
        assert!(new.request(false,&[Scope::User],cx).is_none());
        assert!(new.request(true,&[Scope::Org],cx).is_none());
    });
}
