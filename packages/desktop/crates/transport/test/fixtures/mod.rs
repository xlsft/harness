pub const CLEAN_END: &[u8] = b"\x02\0\0\0\x02{}";
pub const STREAM_FAILURE: &[u8] =
    br#"{"error":{"code":"resource_exhausted","message":"subscriber too slow"}}"#;
pub const PERMISSION_FAILURE: &[u8] =
    br#"{"code":"permission_denied","message":"private content"}"#;
