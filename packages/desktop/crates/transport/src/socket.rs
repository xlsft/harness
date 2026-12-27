//! Single-use socket tickets are confined to the local sidecar connection.

use super::{Client, Error};
use futures_util::{SinkExt, StreamExt};
use std::time::Duration;
use tokio::{net::TcpStream, time::timeout};
use tokio_tungstenite::{
    WebSocketStream, client_async_with_config,
    tungstenite::{
        client::IntoClientRequest,
        http::{HeaderValue, Request, header::SEC_WEBSOCKET_PROTOCOL},
        protocol::WebSocketConfig,
    },
};

pub use tokio_tungstenite::tungstenite::Message;

const SOCKET_TIMEOUT: Duration = Duration::from_secs(15);
const SOCKET_WRITE_TIMEOUT: Duration = Duration::from_secs(30);
const SOCKET_FRAME_LIMIT: usize = 16 * 1024 * 1024;

/// One authenticated sidecar socket, closed when its owning task ends.
pub struct Socket(WebSocketStream<TcpStream>);

impl Client {
    /// Attach to a terminal using the one-time ticket from create or attach.
    pub async fn terminal_socket(&self, ticket: String) -> Result<Socket, Error> {
        self.socket("Terminal", "harness-terminal.v1", ticket).await
    }

    /// Attach to a browser using the one-time ticket from open.
    pub async fn browser_socket(&self, ticket: String) -> Result<Socket, Error> {
        self.socket("Browser", "harness-browser.v1", ticket).await
    }

    fn handshake(&self, host: &str, protocol: &str, ticket: &str) -> Result<Request<()>, Error> {
        if ticket.is_empty()
            || !ticket
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
        {
            return Err(Error::Unauthenticated);
        }
        let mut request = format!("ws://{}/harness.agent.v1.{host}/socket", self.address)
            .into_client_request()
            .map_err(|_| Error::Endpoint)?;
        let mut protocols = HeaderValue::from_str(&format!("{protocol}, ticket.{ticket}"))
            .map_err(|_| Error::Unauthenticated)?;
        protocols.set_sensitive(true);
        request
            .headers_mut()
            .insert(SEC_WEBSOCKET_PROTOCOL, protocols);
        Ok(request)
    }

    async fn socket(&self, host: &str, protocol: &str, ticket: String) -> Result<Socket, Error> {
        let request = self.handshake(host, protocol, &ticket)?;
        timeout(SOCKET_TIMEOUT, async {
            // Connect directly. Following a redirect would disclose the one-time ticket.
            let stream = TcpStream::connect(self.address)
                .await
                .map_err(|_| Error::Connection)?;
            let config = WebSocketConfig::default()
                .max_frame_size(Some(SOCKET_FRAME_LIMIT))
                .max_message_size(Some(SOCKET_FRAME_LIMIT));
            let (socket, response) = client_async_with_config(request, stream, Some(config))
                .await
                .map_err(|_| Error::Connection)?;
            if response
                .headers()
                .get(SEC_WEBSOCKET_PROTOCOL)
                .is_none_or(|v| v != protocol)
            {
                return Err(Error::Protocol);
            }
            Ok(Socket(socket))
        })
        .await?
    }
}

impl Socket {
    /// Pull a binary or text frame and flush automatic pong responses.
    pub async fn receive(&mut self) -> Result<Message, Error> {
        loop {
            match self.0.next().await {
                Some(Ok(frame @ (Message::Binary(_) | Message::Text(_)))) => return Ok(frame),
                Some(Ok(Message::Ping(_))) => timeout(SOCKET_WRITE_TIMEOUT, self.0.flush())
                    .await?
                    .map_err(|_| Error::Connection)?,
                Some(Ok(Message::Pong(_))) => continue,
                _ => return Err(Error::Connection),
            }
        }
    }

    /// Wait for the peer to accept one frame. No writes are replayed on disconnect.
    pub async fn send(&mut self, frame: Message) -> Result<(), Error> {
        timeout(SOCKET_WRITE_TIMEOUT, self.0.send(frame))
            .await?
            .map_err(|_| Error::Connection)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ticket_is_sensitive_and_never_in_the_uri() {
        let client = Client::new("http://127.0.0.1:8074", "secret").unwrap();
        let request = client
            .handshake("Terminal", "harness-terminal.v1", "a_b-1")
            .unwrap();
        assert_eq!(
            request.uri(),
            "ws://127.0.0.1:8074/harness.agent.v1.Terminal/socket"
        );
        let protocols = &request.headers()[SEC_WEBSOCKET_PROTOCOL];
        assert_eq!(protocols, "harness-terminal.v1, ticket.a_b-1");
        assert!(protocols.is_sensitive());
        assert!(!format!("{request:?}").contains("a_b-1"));
        assert!(!request.headers().contains_key("authorization"));
        for ticket in ["", "hello,secret", "foo\r\nx: injected"] {
            assert!(
                client
                    .handshake("Browser", "harness-browser.v1", ticket)
                    .is_err()
            );
        }
    }
}
