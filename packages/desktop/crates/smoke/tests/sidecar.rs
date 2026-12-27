//! Live native interop check. run.sh owns the throwaway profile and local gateway.
mod common;
#[path = "sidecar/terminal.rs"]
mod terminal;

use harness_auth::Auth;
use harness_platform::Supervisor;
use harness_session::{Apply, Session};
use harness_transport::{Client, Error, Subscription};
use harness_wire::harness::{
    agent::v1::{
        CloseSessionRequest, CreateSessionRequest, InitializeRequest, ListSessionsRequest,
        SendUserMessageRequest, session_event::Event, turn_finished,
    },
    llm::v1::{ContentBlock, TextBlock, content_block::Block},
};
use std::{env, path::PathBuf, time::Duration};
use tokio::time::timeout;

const SCENARIO_TIMEOUT: Duration = Duration::from_secs(30);

#[tokio::test]
#[ignore = "run crates/smoke/run.sh to build and start the isolated Go fixture"]
async fn resume_a_live_turn() -> Result<(), Box<dyn std::error::Error>> {
    let dir = PathBuf::from(env::var("HARNESS_SMOKE_DIR")?);
    let binary = dir.join("harness-client");
    let home = dir.join("profile");
    let auth = Auth::new(&binary, env!("CARGO_PKG_VERSION")).with_home(&home);
    assert!(!auth.whoami().await?.signed_in);
    assert!(auth.machine().await?.server_url.is_empty());
    timeout(
        SCENARIO_TIMEOUT,
        auth.login(
            &common::gateway("HARNESS_SMOKE_GATEWAY"),
            None,
            |_, code| {
                assert_eq!(code, "TEST-CODE");
            },
        ),
    )
    .await??;
    assert!(auth.whoami().await?.signed_in);
    let mut supervisor = Supervisor::new(binary).with_home(home);
    let endpoint = supervisor.endpoint()?;
    let denied = Client::new(endpoint.url(), "invalid-sidecar-token")?;
    assert_eq!(
        denied.list_sessions(ListSessionsRequest::default()).await,
        Err(Error::Unauthenticated)
    );

    let client = Client::new(endpoint.url(), endpoint.token())?;
    let mut session = timeout(SCENARIO_TIMEOUT, run_turn(&client)).await??;
    timeout(SCENARIO_TIMEOUT, terminal::exercise(&client)).await??;
    supervisor.stop()?;

    let restarted = supervisor.endpoint()?;
    let client = Client::new(restarted.url(), restarted.token())?;
    timeout(SCENARIO_TIMEOUT, reopen(&client, &mut session)).await??;
    supervisor.stop()?;
    Ok(())
}

async fn run_turn(client: &Client) -> Result<Session, Error> {
    let init = client
        .initialize(InitializeRequest {
            frontend: "desktop".into(),
            frontend_version: env!("CARGO_PKG_VERSION").into(),
        })
        .await?;
    assert!(init.model_ids.iter().any(|id| id == "fake-model"));
    let created = client
        .create_session(CreateSessionRequest::default())
        .await?
        .session
        .expect("session missing from CreateSession");
    assert!(created.no_folder);
    let listed = client.list_sessions(ListSessionsRequest::default()).await?;
    assert!(listed.sessions.iter().any(|entry| entry.id == created.id));

    let mut session = Session::new(created.id);
    let mut stream = client.subscribe(session.subscribe()).await?;
    while !session.caught_up() {
        consume(&mut stream, &mut session).await?;
    }
    assert!(!session.log_id().is_empty());
    assert_eq!(session.info().unwrap().id, session.id());

    client
        .send_user_message(SendUserMessageRequest {
            session_id: session.id().into(),
            uuid: "smoke-prompt".into(),
            content: vec![ContentBlock {
                block: Some(Block::Text(TextBlock {
                    text: "hello".into(),
                    ..Default::default()
                })),
            }],
            ..Default::default()
        })
        .await?;

    // Cancel only the reader. The sidecar must finish the turn without a second send.
    while !session
        .events()
        .iter()
        .any(|frame| matches!(frame.event, Some(Event::UserMessage(_))))
    {
        consume(&mut stream, &mut session).await?;
    }
    drop(stream);
    let resume = session.subscribe();
    assert!(resume.after_seq > 0);
    let mut stream = client.subscribe(resume).await?;
    while !session.caught_up()
        || !session
            .events()
            .iter()
            .any(|frame| matches!(frame.event, Some(Event::TurnFinished(_))))
    {
        consume(&mut stream, &mut session).await?;
    }

    assert_single_turn(&session);
    client
        .close_session(CloseSessionRequest {
            session_id: session.id().into(),
        })
        .await?;
    while let Some(frame) = stream.next().await? {
        session.apply(frame);
    }
    assert!(session.ended());
    Ok(session)
}

async fn reopen(client: &Client, session: &mut Session) -> Result<(), Error> {
    let reopened = client
        .create_session(CreateSessionRequest {
            resume_session_id: session.id().into(),
            ..Default::default()
        })
        .await?
        .session
        .expect("session missing after restart");
    assert_eq!(reopened.id, session.id());

    // The persisted transcript is the same, but sequence numbers belong to a new log.
    let mut stale = client.subscribe(session.subscribe()).await?;
    let announcement = stale.next().await?.expect("missing log announcement");
    assert_eq!(session.apply(announcement), Apply::ReplayRequired);
    drop(stale);
    let replay = session.subscribe();
    assert_eq!(replay.after_seq, 0);
    let mut stream = client.subscribe(replay).await?;
    while !session.caught_up() {
        consume(&mut stream, session).await?;
    }
    assert!(!session.ended());
    assert_single_turn(session);
    Ok(())
}

fn assert_single_turn(session: &Session) {
    let mut prompts = 0;
    let mut answers = 0;
    for event in session
        .events()
        .iter()
        .filter_map(|frame| frame.event.as_ref())
    {
        match event {
            Event::UserMessage(message) => {
                assert_eq!(message.client_uuids, ["smoke-prompt"]);
                prompts += 1;
            }
            Event::AssistantMessage(message) => {
                assert!(message.content.iter().any(
                    |block| matches!(&block.block, Some(Block::Text(text)) if text.text == "ok")
                ));
                answers += 1;
            }
            Event::TurnFinished(turn) => assert_eq!(turn.result(), turn_finished::Result::Success),
            _ => {}
        }
    }
    assert_eq!((prompts, answers), (1, 1));
}

async fn consume(stream: &mut Subscription, session: &mut Session) -> Result<(), Error> {
    let frame = stream.next().await?.expect("premature end of session");
    assert!(matches!(
        session.apply(frame),
        Apply::Applied | Apply::Control
    ));
    Ok(())
}
