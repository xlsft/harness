//! Authenticated Connect RPCs to the desktop's local harness-client process.

mod artifact;
mod error;
pub mod socket;
mod subscription;

pub use error::Error;
pub use subscription::Subscription;

use bytes::BytesMut;
use harness_wire::{harness::agent::v1::*, prost::Message};
use reqwest::{
    Response, StatusCode,
    header::{AUTHORIZATION, CONTENT_TYPE, HeaderValue},
};
use std::net::SocketAddr;
use std::time::Duration;
use tokio::time::timeout;

const UNARY_TYPE: &str = "application/proto";
const STREAM_TYPE: &str = "application/connect+proto";
const UNARY_TIMEOUT: Duration = Duration::from_secs(60);
const MAX_MESSAGE_BYTES: usize = 64 * 1024 * 1024;

/// One immutable sidecar connection. Clones share the HTTP pool and credentials.
#[derive(Clone)]
pub struct Client {
    http: reqwest::Client,
    address: SocketAddr,
    authorization: HeaderValue,
}

macro_rules! unary {
    ($method:ident, $path:ident, $request:ident, $response:ident) => {
        #[doc = concat!("Send one generated ", stringify!($request), " without automatic retries.")]
        pub async fn $method(&self, request: $request) -> Result<$response, Error> {
            self.unary(agent_service::$path, request).await
        }
    };
}

impl Client {
    /// Bind a bearer token exclusively to a numeric HTTP loopback endpoint.
    pub fn new(url: &str, token: &str) -> Result<Self, Error> {
        let address = url
            .trim_end_matches('/')
            .strip_prefix("http://")
            .and_then(|s| s.parse::<SocketAddr>().ok())
            .filter(|addr| addr.ip().is_loopback() && addr.port() != 0)
            .ok_or(Error::Endpoint)?;
        if token.is_empty() || !token.bytes().all(|byte| byte.is_ascii_graphic()) {
            return Err(Error::Unauthenticated);
        }
        let mut authorization = HeaderValue::from_str(&format!("Bearer {token}"))
            .map_err(|_| Error::Unauthenticated)?;
        authorization.set_sensitive(true);
        let http = reqwest::Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .retry(reqwest::retry::never())
            .build()?;
        Ok(Self {
            http,
            address,
            authorization,
        })
    }

    unary!(
        initialize,
        INITIALIZE,
        InitializeRequest,
        InitializeResponse
    );
    unary!(
        list_sessions,
        LIST_SESSIONS,
        ListSessionsRequest,
        ListSessionsResponse
    );
    unary!(
        list_recent_folders,
        LIST_RECENT_FOLDERS,
        ListRecentFoldersRequest,
        ListRecentFoldersResponse
    );
    unary!(
        create_session,
        CREATE_SESSION,
        CreateSessionRequest,
        CreateSessionResponse
    );
    unary!(
        close_session,
        CLOSE_SESSION,
        CloseSessionRequest,
        CloseSessionResponse
    );
    unary!(
        send_user_message,
        SEND_USER_MESSAGE,
        SendUserMessageRequest,
        SendUserMessageResponse
    );
    unary!(
        remove_queued_message,
        REMOVE_QUEUED_MESSAGE,
        RemoveQueuedMessageRequest,
        RemoveQueuedMessageResponse
    );
    unary!(
        update_session,
        UPDATE_SESSION,
        UpdateSessionRequest,
        UpdateSessionResponse
    );
    unary!(set_model, SET_MODEL, SetModelRequest, SetModelResponse);
    unary!(set_effort, SET_EFFORT, SetEffortRequest, SetEffortResponse);
    unary!(
        set_permission_mode,
        SET_PERMISSION_MODE,
        SetPermissionModeRequest,
        SetPermissionModeResponse
    );
    unary!(
        set_acp_mode,
        SET_ACP_MODE,
        SetAcpModeRequest,
        SetAcpModeResponse
    );
    unary!(interrupt, INTERRUPT, InterruptRequest, InterruptResponse);
    unary!(
        respond_to_permission,
        RESPOND_TO_PERMISSION,
        RespondToPermissionRequest,
        RespondToPermissionResponse
    );
    unary!(
        answer_question,
        ANSWER_QUESTION,
        AnswerQuestionRequest,
        AnswerQuestionResponse
    );
    unary!(
        respond_to_plan,
        RESPOND_TO_PLAN,
        RespondToPlanRequest,
        RespondToPlanResponse
    );
    unary!(
        background_tool_call,
        BACKGROUND_TOOL_CALL,
        BackgroundToolCallRequest,
        BackgroundToolCallResponse
    );
    unary!(stop_task, STOP_TASK, StopTaskRequest, StopTaskResponse);

    /// Open a replay and live event stream. Dropping the subscription cancels it.
    pub async fn subscribe(&self, request: SubscribeRequest) -> Result<Subscription, Error> {
        self.stream(agent_service::SUBSCRIBE, &request, request.control)
            .await
    }

    /// Start a Connect stream. Only enable the stall watchdog for procedures with heartbeats.
    pub async fn stream<T: Message + Default>(
        &self,
        path: &'static str,
        request: &impl Message,
        heartbeats: bool,
    ) -> Result<Subscription<T>, Error> {
        if !path.starts_with('/') {
            return Err(Error::Endpoint);
        }
        let body = subscription::encode(request)?;
        let response = timeout(
            subscription::STALL_TIMEOUT,
            self.post(path, STREAM_TYPE, body),
        )
        .await??;
        Ok(Subscription::new(response, heartbeats))
    }

    /// Send a single protobuf request to a generated Connect procedure path.
    pub async fn unary<T: Message + Default>(
        &self,
        path: &'static str,
        request: impl Message,
    ) -> Result<T, Error> {
        if !path.starts_with('/') {
            return Err(Error::Endpoint);
        }
        timeout(UNARY_TIMEOUT, async {
            let response = self.post(path, UNARY_TYPE, request.encode_to_vec()).await?;
            T::decode(read_body(response).await?).map_err(|_| Error::Protocol)
        })
        .await?
    }

    async fn post(&self, path: &str, kind: &str, body: Vec<u8>) -> Result<Response, Error> {
        let response = self
            .http
            .post(format!("http://{}{path}", self.address))
            .header(AUTHORIZATION, self.authorization.clone())
            .header("Connect-Protocol-Version", "1")
            .header(CONTENT_TYPE, kind)
            .body(body)
            .send()
            .await?;
        match response.status() {
            StatusCode::UNAUTHORIZED => return Err(Error::Unauthenticated),
            StatusCode::OK => {}
            status => return Err(Error::http(status, &read_body(response).await?)),
        }
        let content_type = response
            .headers()
            .get(CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.split(';').next());
        if content_type != Some(kind) {
            return Err(Error::Protocol);
        }
        Ok(response)
    }
}

async fn read_body(mut response: Response) -> Result<BytesMut, Error> {
    let mut body = BytesMut::new();
    while let Some(chunk) = response.chunk().await? {
        if chunk.len() > MAX_MESSAGE_BYTES - body.len() {
            return Err(Error::MessageTooLarge);
        }
        body.extend_from_slice(&chunk);
    }
    Ok(body)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bearer_credentials_stay_local() {
        for url in [
            "http://192.0.2.1:4900",
            "http://127.0.0.1:4900@outside.example",
            "http://127.0.0.1:0",
            "http://localhost:4900",
            "http://127.0.0.1:4900/path",
        ] {
            assert!(matches!(Client::new(url, "token"), Err(Error::Endpoint)));
        }
        let url = "http://127.0.0.1:4900";
        for token in ["", " ", "bad\r\nx: injected"] {
            assert!(matches!(
                Client::new(url, token),
                Err(Error::Unauthenticated)
            ));
        }
        let client = Client::new(url, "secret").unwrap();
        assert!(client.authorization.is_sensitive());
        assert!(!format!("{:?}", client.authorization).contains("secret"));
    }
}
