use crate::{Error, MAX_MESSAGE_BYTES};
use bytes::{Buf, BufMut, BytesMut};
use harness_wire::{harness::agent::v1::SubscribeResponse, prost::Message};
use reqwest::Response;
use serde_json::Value;
use std::{marker::PhantomData, time::Duration};
use tokio::time::timeout;

// Allow two missed 15-second heartbeats, matching the existing session reader.
pub(super) const STALL_TIMEOUT: Duration = Duration::from_secs(35);
const HEADER_BYTES: usize = 5;
const END_STREAM: u8 = 2;

pub(super) fn encode(request: &impl Message) -> Result<Vec<u8>, Error> {
    let length = u32::try_from(request.encoded_len()).map_err(|_| Error::MessageTooLarge)?;
    let mut body = Vec::with_capacity(HEADER_BYTES + length as usize);
    body.put_u8(0);
    body.put_u32(length);
    request.encode(&mut body).map_err(|_| Error::Protocol)?;
    Ok(body)
}

/// Pull-based stream with no detached reader. Dropping it releases the HTTP body.
pub struct Subscription<T = SubscribeResponse> {
    message: PhantomData<T>,
    response: Option<Response>,
    buffer: BytesMut,
    control: bool,
}

impl<T: Message + Default> Subscription<T> {
    pub(super) fn new(response: Response, control: bool) -> Self {
        Self {
            message: PhantomData,
            response: Some(response),
            buffer: BytesMut::new(),
            control,
        }
    }

    /// Read one ordered event or control message. None signals a clean Connect end.
    /// An error terminates the subscription. An interrupted read retains partial data.
    pub async fn next(&mut self) -> Result<Option<T>, Error> {
        let Some(response) = self.response.as_mut() else {
            return Ok(None);
        };
        let read = read_frame(response, &mut self.buffer);
        let result = if self.control {
            timeout(STALL_TIMEOUT, read)
                .await
                .unwrap_or(Err(Error::Timeout))
        } else {
            read.await
        };
        if !matches!(result, Ok(Some(_))) {
            self.response = None;
            self.buffer = BytesMut::new();
        }
        result
    }
}

async fn read_frame<T: Message + Default>(
    response: &mut Response,
    buffer: &mut BytesMut,
) -> Result<Option<T>, Error> {
    loop {
        if let Some((flags, payload)) = take_frame(buffer)? {
            if flags == END_STREAM {
                finish(&payload)?;
                return Ok(None);
            }
            return T::decode(payload).map(Some).map_err(|_| Error::Protocol);
        }
        let chunk = response.chunk().await?.ok_or(Error::Connection)?;
        buffer.extend_from_slice(&chunk);
    }
}

fn take_frame(buffer: &mut BytesMut) -> Result<Option<(u8, BytesMut)>, Error> {
    if buffer.len() < HEADER_BYTES {
        return Ok(None);
    }
    let mut header = &buffer[..HEADER_BYTES];
    let flags = header.get_u8();
    // The client does not negotiate compression.
    if !matches!(flags, 0 | END_STREAM) {
        return Err(Error::Protocol);
    }
    let length = header.get_u32() as usize;
    if length > MAX_MESSAGE_BYTES {
        return Err(Error::MessageTooLarge);
    }
    if buffer.len() < HEADER_BYTES + length {
        return Ok(None);
    }
    buffer.advance(HEADER_BYTES);
    Ok(Some((flags, buffer.split_to(length))))
}

fn finish(payload: &[u8]) -> Result<(), Error> {
    let value: Value = serde_json::from_slice(payload).map_err(|_| Error::Protocol)?;
    let fields = value.as_object().ok_or(Error::Protocol)?;
    if let Some(error) = fields.get("error").filter(|error| !error.is_null()) {
        let code = error
            .get("code")
            .and_then(Value::as_str)
            .ok_or(Error::Protocol)?;
        return Err(Error::rpc(code));
    }
    Ok(())
}

#[cfg(test)]
#[path = "../test/fixtures/mod.rs"]
mod fixtures;

#[cfg(test)]
mod tests {
    use super::*;
    use harness_wire::harness::agent::v1::SubscribeRequest;
    use reqwest::StatusCode;

    #[test]
    fn subscription_preserves_the_cursor_and_control_flag() {
        let request = SubscribeRequest {
            session_id: "s1".into(),
            after_seq: (1_i64 << 54) + 1,
            control: true,
        };
        let bytes = encode(&request).unwrap();
        let mut input = BytesMut::from(bytes.as_slice());
        let (flags, payload) = take_frame(&mut input).unwrap().unwrap();
        assert_eq!(flags, 0);
        assert_eq!(SubscribeRequest::decode(payload).unwrap(), request);
        assert!(input.is_empty());
    }

    #[test]
    fn partial_frames_survive_every_split_and_leave_the_next_frame_buffered() {
        let response = SubscribeResponse {
            log_id: "A".into(),
            ..Default::default()
        };
        let mut frame = vec![0];
        frame.put_u32(response.encoded_len() as u32);
        response.encode(&mut frame).unwrap();
        for split in 0..frame.len() {
            let mut input = BytesMut::from(&frame[..split]);
            assert_eq!(take_frame(&mut input), Ok(None));
            input.extend_from_slice(&frame[split..]);
            input.extend_from_slice(fixtures::CLEAN_END);
            let (flags, payload) = take_frame(&mut input).unwrap().unwrap();
            assert_eq!(flags, 0);
            assert_eq!(SubscribeResponse::decode(payload).unwrap(), response);
            let (flags, payload) = take_frame(&mut input).unwrap().unwrap();
            assert_eq!(flags, END_STREAM);
            assert_eq!(finish(&payload), Ok(()));
            assert!(input.is_empty());
        }
    }

    #[test]
    fn rejects_invalid_flags_and_excessive_lengths_before_reading_payloads() {
        for flags in [1, 3, 4, u8::MAX] {
            let mut header = BytesMut::from(&[flags, 0, 0, 0, 0][..]);
            assert_eq!(take_frame(&mut header), Err(Error::Protocol));
        }
        let mut header = BytesMut::from(&[0, 255, 255, 255, 255][..]);
        assert_eq!(take_frame(&mut header), Err(Error::MessageTooLarge));
    }

    #[test]
    fn maps_only_connect_codes_and_rejects_invalid_trailers() {
        let error = Error::http(StatusCode::FORBIDDEN, fixtures::PERMISSION_FAILURE);
        assert_eq!(
            error,
            Error::Rpc {
                code: "permission_denied".into()
            }
        );
        assert!(!error.is_retryable());
        assert!(Error::http(StatusCode::BAD_GATEWAY, b"").is_retryable());
        let error = finish(fixtures::STREAM_FAILURE).unwrap_err();
        assert!(error.is_retryable());
        assert_eq!(
            error,
            Error::Rpc {
                code: "resource_exhausted".into()
            }
        );
        assert_eq!(finish(b"[]"), Err(Error::Protocol));
        assert_eq!(finish(br#"{"error":{}}"#), Err(Error::Protocol));
    }
}
