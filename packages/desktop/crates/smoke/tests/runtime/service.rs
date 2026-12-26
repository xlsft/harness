use super::Window;
use harness_actions::{Service, Update};
use harness_wire::harness::agent::v1::{
    FileKind, GetContextUsageRequest, GetUserPreferencesRequest, ListFileRootsRequest,
    ListFilesRequest, ListTasksRequest, ListTerminalsRequest, ReadFileRequest, WatchInboxRequest,
    watch_inbox_response,
};
use std::{fs, path::Path};

impl Window {
    pub(super) async fn check_features(&self, service: &Service, id: &str, project: &Path) {
        let checks = async {
            let mut inbox = service.watch_inbox(WatchInboxRequest {}).await.unwrap();
            assert!(matches!(
                inbox
                    .next()
                    .await
                    .unwrap()
                    .expect("missing inbox snapshot boundary")
                    .event,
                Some(watch_inbox_response::Event::CaughtUp(true))
            ));
            let (tasks, terminals, preferences, context) = tokio::try_join!(
                service.list_tasks(ListTasksRequest {
                    session_id: id.into()
                }),
                service.list_terminals(ListTerminalsRequest {
                    session_id: id.into()
                }),
                service.get_user_preferences(GetUserPreferencesRequest {}),
                service.get_context_usage(GetContextUsageRequest {
                    session_id: id.into()
                })
            )
            .expect("independent queries should share the live connection");
            assert!(tasks.tasks.is_empty());
            assert!(terminals.terminals.is_empty());
            let preferences = preferences.preferences.unwrap();
            assert!(preferences.managed_policy.is_some());
            assert!(preferences.auto_compact_pct > 0);
            let context = context.usage.unwrap();
            assert_eq!(context.model, "fake-model");
            assert!(context.used_tokens > 0);
            assert_eq!(
                context
                    .categories
                    .iter()
                    .map(|entry| entry.tokens)
                    .sum::<i64>(),
                context.context_window
            );
            check_files(service, id, project).await;
        };

        self.during_queries(id, checks).await;
    }

    pub(super) async fn during_queries(&self, id: &str, checks: impl Future<Output = ()>) {
        // Keep draining window updates while independent feature requests are pending.
        tokio::pin!(checks);
        loop {
            tokio::select! {
                () = &mut checks => break,
                update = self.updates.recv() => match update.unwrap() {
                    Update::Catalog(list) => assert!(list.get(id).is_some()),
                    Update::Session(session) => assert_eq!(session.read().unwrap().id(), id),
                    _ => panic!("unexpected update during feature queries"),
                }
            }
        }
    }
}

async fn check_files(service: &Service, id: &str, project: &Path) {
    const FILE: &str = "notes.md";
    const CONTENT: &str = "# Notes\n";
    fs::write(project.join(FILE), CONTENT).unwrap();
    let (roots, listing) = tokio::try_join!(
        service.list_file_roots(ListFileRootsRequest {
            session_id: id.into()
        }),
        service.list_files(ListFilesRequest {
            session_id: id.into(),
            ..Default::default()
        })
    )
    .unwrap();
    let root = roots.roots.first().unwrap();
    assert!(!root.missing);
    assert_eq!(
        Path::new(&root.path).canonicalize().unwrap(),
        project.canonicalize().unwrap()
    );
    let entry = listing
        .entries
        .iter()
        .find(|file| file.name == FILE)
        .unwrap();
    assert_eq!(entry.kind(), FileKind::File);
    let request = ReadFileRequest {
        session_id: id.into(),
        path: entry.path.clone(),
        ..Default::default()
    };
    let file = service.read_file(request.clone()).await.unwrap();
    assert_eq!(file.text, CONTENT);
    assert_eq!(file.size, entry.size);
    assert!(!file.etag.is_empty());
    let cached = service
        .read_file(ReadFileRequest {
            if_none_match: file.etag,
            ..request
        })
        .await
        .unwrap();
    assert!(cached.not_modified && cached.text.is_empty());

    let error = service
        .read_file(ReadFileRequest {
            session_id: id.into(),
            path: "../gateway.log".into(),
            ..Default::default()
        })
        .await
        .expect_err("the fixture log is outside the session directory");
    assert!(!error.is_empty() && !error.contains("gateway.log"));
}
