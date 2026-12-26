use reqwest::StatusCode;
use serde_json::Value;

/// Transport failures omit credentials, user content and server-supplied error text.
#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum Error {
    /// The target is not a local sidecar address.
    #[error("invalid sidecar address")]
    Endpoint,
    /// The token is absent, malformed or rejected.
    #[error("sidecar authentication failed")]
    Unauthenticated,
    /// The service cannot be reached or the stream ended without a Connect trailer.
    #[error("sidecar connection interrupted")]
    Connection,
    /// A unary deadline or a stream heartbeat deadline expired.
    #[error("sidecar timed out")]
    Timeout,
    /// The response is not a valid Connect protobuf message.
    #[error("invalid sidecar response")]
    Protocol,
    /// A single message exceeded the desktop memory budget.
    #[error("sidecar message too large")]
    MessageTooLarge,
    /// A remote application failure, preserving the Connect code for domain mapping.
    #[error("sidecar RPC failed ({code})")]
    Rpc {
        /// Connect error code.
        code: String,
    },
}

impl Error {
    /// Whether a subscription can be safely reopened from its last applied sequence.
    /// Never use this to replay a mutation.
    pub fn is_retryable(&self) -> bool {
        match self {
            Self::Connection | Self::Timeout => true,
            Self::Rpc { code } => matches!(
                code.as_str(),
                "unavailable" | "deadline_exceeded" | "resource_exhausted"
            ),
            _ => false,
        }
    }

    pub(super) fn http(status: StatusCode, body: &[u8]) -> Self {
        if let Ok(value) = serde_json::from_slice::<Value>(body)
            && let Some(code) = value.get("code").and_then(Value::as_str)
        {
            return Self::rpc(code);
        }
        Self::rpc(match status.as_u16() {
            400 => "internal",
            403 => "permission_denied",
            404 => "unimplemented",
            429 | 502..=504 => "unavailable",
            _ => "unknown",
        })
    }

    pub(super) fn rpc(code: &str) -> Self {
        if code == "unauthenticated" {
            return Self::Unauthenticated;
        }
        if code.is_empty()
            || code.len() > 32
            || !code.bytes().all(|c| c.is_ascii_lowercase() || c == b'_')
        {
            return Self::Protocol;
        }
        Self::Rpc {
            code: code.to_owned(),
        }
    }
}

impl From<reqwest::Error> for Error {
    fn from(error: reqwest::Error) -> Self {
        if error.is_timeout() {
            Self::Timeout
        } else {
            Self::Connection
        }
    }
}

impl From<tokio::time::error::Elapsed> for Error {
    fn from(_: tokio::time::error::Elapsed) -> Self {
        Self::Timeout
    }
}
