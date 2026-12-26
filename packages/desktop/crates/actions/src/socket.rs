//! The host selects endpoints. Panes own only one-use tickets and bounded message queues.

use crate::{Call, Command, Service};
use async_channel::{Receiver, Sender};
use harness_locales::tt;
use std::time::{Duration, Instant};

/// The only two ticket-authenticated sidecar surfaces.
#[derive(Clone, Copy)]
pub enum Host {
    Browser,
    Terminal,
}

/// Text control messages and unmodified binary data.
pub enum Frame {
    Text(String),
    Binary(Vec<u8>),
}

/// Dropping the output receiver cancels the owning worker immediately.
pub struct Socket {
    pub input: Sender<Frame>,
    pub output: Receiver<Frame>,
}

/// Retry with a new ticket, capped like the other desktop host.
pub fn retry_delay(attempt: u32) -> Option<Duration> {
    (attempt < 8).then(|| Duration::from_millis((250_u64 << attempt).min(5000)))
}

impl Service {
    /// Redeem the ticket once. Callers must obtain a fresh ticket on reconnect.
    pub async fn socket(&self, host: Host, ticket: String) -> Result<Socket, String> {
        let (reply, result) = async_channel::bounded(1);
        self.commands
            .send(Command::Socket(Box::new(Call {
                request: (host, ticket),
                submitted: Instant::now(),
                reply,
            })))
            .await
            .map_err(|_| tt("The connection closed"))?;
        result
            .recv()
            .await
            .map_err(|_| tt("The connection closed"))?
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bounded_backoff_never_overflows() {
        let delays: Vec<_> = (0..10)
            .filter_map(retry_delay)
            .map(|d| d.as_millis())
            .collect();
        assert_eq!(delays, [250, 500, 1000, 2000, 4000, 5000, 5000, 5000]);
        assert_eq!(retry_delay(u32::MAX), None);
    }
}
