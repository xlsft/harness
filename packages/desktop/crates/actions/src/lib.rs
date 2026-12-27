mod service;
pub mod socket;
mod stream;

pub use service::{Call, Query, Service};
pub use stream::{Stream, StreamQuery};

use harness_session::{Catalog, Session};
use harness_wire::harness::agent::v1::{
    AnswerQuestionRequest, CreateSessionRequest, InitializeResponse, RecentFolder,
    RemoveQueuedMessageRequest, RespondToPermissionRequest, RespondToPlanRequest,
    SendUserMessageRequest, SetAcpModeRequest, SetEffortRequest, SetModelRequest,
    SetPermissionModeRequest, UpdateSessionRequest,
};
use std::sync::{Arc, RwLock};

/// Identity for the account picker. Never persist a full authentication response.
#[derive(Clone, serde::Serialize, serde::Deserialize, PartialEq, Eq)]
pub struct RecentAccount {
    pub server: String,
    pub email: String,
    #[serde(default)]
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alias: Option<String>,
}

/// User intents handled by the app's connected service.
pub enum Command {
    /// Run a feature operation without blocking command dispatch.
    Query(Query),
    /// Start a bounded stream tied to the current connection.
    Stream(StreamQuery),
    Socket(Box<Call<(socket::Host, String), socket::Socket>>),
    Login(String),
    CancelLogin,
    /// Sign out and request a single device login against a different destination.
    SwitchAccount(String),
    Logout,
    Retry,
    /// Select a tunnel owned by the local client. None returns to this computer.
    SwitchHost(Option<String>),
    Open(String),
    /// Release the window reader without interrupting a running turn.
    Deselect,
    /// Start a new session with the composer’s generated request.
    Create(Box<CreateSessionRequest>),
    Send(SendUserMessageRequest),
    /// Apply the specified metadata fields. Archiving also archives listed descendants.
    UpdateSession(UpdateSessionRequest),
    /// Permanently remove one session after detaching its immediate children.
    DeleteSession(harness_wire::harness::agent::v1::DeleteSessionRequest),
    SetModel(SetModelRequest),
    SetEffort(SetEffortRequest),
    SetPermissionMode(SetPermissionModeRequest),
    SetAcpMode(SetAcpModeRequest),
    Interrupt(String),
    Background {
        session_id: String,
        tool_use_id: String,
    },
    Permission(RespondToPermissionRequest),
    Plan(RespondToPlanRequest),
    Question(AnswerQuestionRequest),
    Withdraw(RemoveQueuedMessageRequest),
}

/// Ordered state changes for one window. Failures carry user-facing messages.
pub enum Update {
    /// The selected server requires a newer desktop. The worker retains credential ownership.
    Upgrade(String),
    SignedOut {
        server: String,
        managed: bool,
        pending: bool,
    },
    /// The device code and verification page of a pending browser login.
    Code {
        uri: String,
        code: String,
    },
    /// The requested host identity. Only the worker receives tunnel credentials.
    Host(Option<String>),
    Connecting,
    /// Verified local account first. Managed devices omit all other identities.
    Accounts {
        recent: Vec<RecentAccount>,
        managed: bool,
    },
    Profile(Box<InitializeResponse>),
    Folders(Vec<RecentFolder>),
    Connected(Catalog),
    /// Replace the session list without changing the active selection.
    Catalog(Catalog),
    Opening(String),
    Session(Arc<RwLock<Session>>),
    /// Acknowledged session ID, used to clear only the submitted draft.
    Sent(String),
    Resolved,
    Error(String),
    Offline(String),
}
