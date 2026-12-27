use harness_transport::{
    Client, Error,
    socket::{Message, Socket},
};
use harness_wire::harness::agent::v1::{
    AttachTerminalRequest, AttachTerminalResponse, CreateTerminalRequest, CreateTerminalResponse,
    KillTerminalRequest, KillTerminalResponse, ListTerminalsRequest, ListTerminalsResponse,
    agent_service,
};
use std::{env, path::Path, time::Duration};
use tokio::time::{sleep, timeout};

const EVENT_TIMEOUT: Duration = Duration::from_secs(10);

pub(super) async fn exercise(client: &Client) -> Result<(), Error> {
    let home = Path::new(&env::var("HARNESS_SMOKE_DIR").unwrap()).join("home");
    assert_eq!(env::var_os("HOME").unwrap(), home);
    assert_eq!(env::var("SHELL").unwrap(), "/bin/sh");
    let created: CreateTerminalResponse = client
        .unary(
            agent_service::CREATE_TERMINAL,
            CreateTerminalRequest {
                cols: 80,
                rows: 24,
                ..Default::default()
            },
        )
        .await?;
    let terminal = created.terminal.unwrap();
    assert!(terminal.running);
    assert_eq!(terminal.shell, "/bin/sh");
    assert_eq!(
        Path::new(&terminal.cwd).canonicalize().unwrap(),
        home.canonicalize().unwrap()
    );
    let id = terminal.terminal_id;
    let mut socket = client.terminal_socket(created.ticket.clone()).await?;
    assert!(client.terminal_socket(created.ticket).await.is_err());
    read_output(&mut socket).await?;
    socket
        .send(Message::Text(
            r#"{"type":"resize","cols":97,"rows":38}"#.into(),
        ))
        .await?;
    // The resizing viewer receives no acknowledgement. Observe the PTY through the RPC.
    timeout(EVENT_TIMEOUT, async {
        loop {
            let listing: ListTerminalsResponse = client
                .unary(
                    agent_service::LIST_TERMINALS,
                    ListTerminalsRequest::default(),
                )
                .await?;
            let info = listing
                .terminals
                .iter()
                .find(|info| info.terminal_id == id)
                .unwrap();
            if (info.cols, info.rows) == (97, 38) {
                return Ok::<_, Error>(());
            }
            sleep(Duration::from_millis(25)).await;
        }
    })
    .await??;
    drop(socket);
    let attached: AttachTerminalResponse = client
        .unary(
            agent_service::ATTACH_TERMINAL,
            AttachTerminalRequest {
                terminal_id: id.clone(),
            },
        )
        .await?;
    assert_eq!(attached.terminal.unwrap().pid, terminal.pid);
    let mut replay = client.terminal_socket(attached.ticket).await?;
    read_output(&mut replay).await?;
    client
        .unary::<KillTerminalResponse>(
            agent_service::KILL_TERMINAL,
            KillTerminalRequest {
                terminal_id: id.clone(),
            },
        )
        .await?;
    let listing: ListTerminalsResponse = client
        .unary(
            agent_service::LIST_TERMINALS,
            ListTerminalsRequest::default(),
        )
        .await?;
    assert!(listing.terminals.iter().all(|info| info.terminal_id != id));
    Ok(())
}

async fn read_output(socket: &mut Socket) -> Result<(), Error> {
    timeout(EVENT_TIMEOUT, async {
        loop {
            if let Message::Binary(output) = socket.receive().await? {
                assert!(!output.is_empty());
                return Ok(());
            }
        }
    })
    .await?
}
