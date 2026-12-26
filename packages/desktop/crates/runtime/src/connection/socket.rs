use crate::describe;
use harness_actions::{
    Call,
    socket::{Frame, Host, Socket},
};
use harness_transport::{Client, socket::Message};

const SOCKET_INPUT_FRAMES: usize = 64;
const SOCKET_OUTPUT_FRAMES: usize = 4;

pub(super) async fn connect(client: Client, call: Call<(Host, String), Socket>) {
    let (host, ticket) = call.request;
    let opening = async {
        match host {
            Host::Browser => client.browser_socket(ticket).await,
            Host::Terminal => client.terminal_socket(ticket).await,
        }
    };
    let result = tokio::select! {
        _ = call.reply.closed() => return,
        result = opening => result,
    };
    let mut stream = match result {
        Ok(stream) => stream,
        Err(error) => {
            let _ = call.reply.send(Err(describe(error).into())).await;
            return;
        }
    };
    let (input, commands) = async_channel::bounded(SOCKET_INPUT_FRAMES);
    let (events, output) = async_channel::bounded(SOCKET_OUTPUT_FRAMES);
    if call.reply.send(Ok(Socket { input, output })).await.is_err() {
        return;
    }
    let transfer = async {
        loop {
            tokio::select! {
                command = commands.recv() => {
                    let frame = match command {
                        Ok(Frame::Text(text)) => Message::Text(text.into()),
                        Ok(Frame::Binary(bytes)) => Message::Binary(bytes.into()),
                        Err(_) => return,
                    };
                    if stream.send(frame).await.is_err() { return; }
                }
                event = stream.receive() => {
                    let frame = match event {
                        Ok(Message::Text(text)) => Frame::Text(text.to_string()),
                        Ok(Message::Binary(data)) => Frame::Binary(data.to_vec()),
                        _ => return,
                    };
                    if events.send(frame).await.is_err() { return; }
                }
            }
        }
    };
    tokio::select! {
        _ = events.closed() => (),
        _ = transfer => (),
    }
}
