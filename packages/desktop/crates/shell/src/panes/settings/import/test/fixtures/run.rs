use super::*;
use crate::Shell;
use gpui::TestAppContext;
use harness_actions::{Command, Query, Service, StreamQuery};
use harness_workspace::Registry;
use std::sync::Arc;

#[gpui::test]
fn cancelled_stream_keeps_completed_rows_and_rescan_discards_previous_consent(
    cx: &mut TestAppContext,
) {
    cx.update(harness_input::init);
    let (commands, requests) = async_channel::bounded(8);
    let service = Service::new(commands.clone());
    let (_events, updates) = async_channel::bounded(1);
    let (shell, cx) = cx.add_window_view(|window, cx| {
        Shell::new(
            commands,
            updates,
            Arc::new(Registry::default()),
            window,
            cx,
            |_, _| unreachable!(),
        )
    });
    let context = PaneContext {
        shell: shell.downgrade(),
        session_id: String::new(),
        session: None,
        section: None,
        service,
    };
    let panel = cx
        .update(|window, cx| open(context, window, cx))
        .downcast::<Imports>()
        .ok()
        .unwrap();
    cx.run_until_parked();
    let Command::Query(Query::ListImportSources(list)) = requests.try_recv().unwrap() else {
        panic!()
    };
    list.reply
        .try_send(Ok(agent::ListImportSourcesResponse {
            sources: vec![agent::ImportSourceInfo {
                id: "example".into(),
                user_level: true,
                ..Default::default()
            }],
            connected: true,
        }))
        .unwrap();
    cx.run_until_parked();
    cx.update(|window, cx| panel.update(cx, |this, cx| this.select(Some(0), window, cx)));
    cx.run_until_parked();
    let Command::Query(Query::ScanImportSource(scan)) = requests.try_recv().unwrap() else {
        panic!()
    };
    let item = agent::ImportSourceItem {
        id: "selected".into(),
        kind: "settings".into(),
        status: Status::New as i32,
        has_secrets: true,
        ..Default::default()
    };
    scan.reply
        .try_send(Ok(agent::ScanImportSourceResponse {
            source_id: scan.request.source_id.clone(),
            items: vec![item.clone()],
            ..Default::default()
        }))
        .unwrap();
    cx.run_until_parked();
    cx.update(|_, cx| {
        panel.update(cx, |this, cx| {
            this.choices.secrets = true;
            this.start(cx);
            this.start(cx);
        })
    });
    cx.run_until_parked();
    let Command::Stream(StreamQuery::RunImportSource(call)) = requests.try_recv().unwrap() else {
        panic!()
    };
    assert_eq!(call.request.item_ids, ["selected"]);
    assert!(call.request.include_secrets && requests.is_empty());
    call.reply
        .try_send(Ok(Some(agent::RunImportSourceResponse {
            event: Some(agent::run_import_source_response::Event::Progress(
                agent::ImportSourceProgress {
                    item: Some(item),
                    ..Default::default()
                },
            )),
        })))
        .unwrap();
    cx.run_until_parked();
    cx.update(|_, cx| {
        panel.update(cx, |this, cx| {
            this.run.cancel();
            assert_eq!(this.run.completed.len(), 1);
            assert!(this.run.cancelled);
            this.scan(cx);
            assert!(!this.choices.secrets);
            assert!(!this.run.started());
        })
    });
    cx.run_until_parked();
    assert!(call.reply.is_closed());
}
