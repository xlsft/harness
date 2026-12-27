use super::super::PaneContext;
use super::*;
use gpui::{TestAppContext, WeakEntity};
use harness_actions::{Command, Query, Service};
use harness_wire::harness::sync::v1::{
    Conflict, ListChangesResponse, PutDocumentResponse, put_document_response,
};

#[gpui::test]
fn pagination_restricts_scopes_and_conflicts_leave_the_editor_intact(cx: &mut TestAppContext) {
    let (commands, requests) = async_channel::bounded(5);
    let ctx = PaneContext {
        shell: WeakEntity::new_invalid(),
        service: Service::new(commands),
        session_id: String::new(),
        session: None,
        section: None,
    };
    let (styles, cx) = cx.add_window_view(|_, cx| Styles::new(ctx, cx));
    cx.run_until_parked();
    for _ in 0..2 {
        match requests.try_recv().unwrap() {
            Command::Query(Query::GetMyAccess(call)) => {
                call.reply.try_send(Ok(Default::default())).unwrap()
            }
            Command::Query(Query::ListChanges(call)) => {
                assert_eq!(
                    call.request.kinds,
                    [
                        DocumentKind::Settings as i32,
                        DocumentKind::OutputStyle as i32
                    ]
                );
                call.reply
                    .try_send(Ok(ListChangesResponse {
                        has_more: true,
                        next_page_token: "continuation".into(),
                        ..Default::default()
                    }))
                    .unwrap();
            }
            _ => panic!("unexpected style request"),
        }
    }
    cx.run_until_parked();
    let Command::Query(Query::ListChanges(call)) = requests.try_recv().unwrap() else {
        panic!("expected continuation")
    };
    assert_eq!(call.request.page_token, "continuation");
    call.reply.try_send(Ok(Default::default())).unwrap();
    cx.run_until_parked();
    cx.update(|window, cx| {
        styles.update(cx, |this, cx| {
            assert!(!this.editable(Scope::Org));
            this.edit(None, window, cx);
            let editor = this.editor.as_ref().unwrap();
            editor
                .name
                .update(cx, |field, cx| field.set_value(" Personal ", window, cx));
            editor.content.update(cx, |field, cx| {
                field.set_value("Explain assumptions.", window, cx)
            });
            this.submit(cx);
            this.submit(cx);
        })
    });
    cx.run_until_parked();
    let Command::Query(Query::PutDocument(call)) = requests.try_recv().unwrap() else {
        panic!("expected style creation")
    };
    let reference = call.request.r#ref.as_ref().unwrap();
    assert_eq!(reference.key, "Personal");
    assert_eq!(reference.scope(), Scope::User);
    assert_eq!(call.request.base_version, Some(0));
    assert!(requests.is_empty());
    call.reply
        .try_send(Ok(PutDocumentResponse {
            result: Some(put_document_response::Result::Conflict(Conflict::default())),
        }))
        .unwrap();
    cx.run_until_parked();
    styles.read_with(cx, |this, cx| {
        assert!(this.save.error().is_some());
        assert_eq!(
            this.editor.as_ref().unwrap().content.read(cx).value(),
            "Explain assumptions."
        );
        assert_eq!(this.catalog.styles(Scope::User).count(), 0);
    });
}
