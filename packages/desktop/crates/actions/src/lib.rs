mod service;
pub mod socket;

pub use service::{Call, Query, Service};

use harness_session::{Catalog, Session};
use harness_wire::harness::agent::v1::{
    AnswerQuestionRequest, CreateSessionRequest, InitializeResponse, RecentFolder,
    RemoveQueuedMessageRequest, RespondToPermissionRequest, RespondToPlanRequest,
    SetAcpModeRequest, SetEffortRequest, SetModelRequest, SetPermissionModeRequest,
    UpdateSessionRequest,
};
use std::sync::{Arc, RwLock};

/// User intents handled by the app's connected service.
pub enum Command {
    /// Run a feature operation without blocking command dispatch.
    Query(Query),
    Socket(Box<Call<(socket::Host, String), socket::Socket>>),
    Login(String),
    CancelLogin,
    Logout,
    Retry,
    Open(String),
    /// Release the window reader without interrupting a running turn.
    Deselect,
    /// Start a new session with the composer’s generated request.
    Create(Box<CreateSessionRequest>),
    Send {
        uuid: String,
        session_id: String,
        text: String,
    },
    /// Apply the specified metadata fields. Archiving also archives listed descendants.
    UpdateSession(UpdateSessionRequest),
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
    SignedOut {
        server: String,
        managed: bool,
    },
    /// The device code and verification page of a pending browser login.
    Code {
        uri: String,
        code: String,
    },
    Connecting,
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
