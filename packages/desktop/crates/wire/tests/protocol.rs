use harness_wire::harness::agent::v1::{
    SessionEvent, SubscribeResponse, UpdateSessionRequest, agent_service, session_event::Event,
};
use harness_wire::prost::Message;

#[test]
fn update_distinguishes_unpinning_from_leaving_the_pin_alone() {
    let update = UpdateSessionRequest {
        pinned: Some(false),
        ..Default::default()
    };
    assert_eq!(update.encode_to_vec(), [0x10, 0]);
    assert_eq!(UpdateSessionRequest::decode(&[][..]).unwrap().pinned, None);
}

#[test]
fn subscribe_preserves_large_sequence_numbers_and_nested_message_presence() {
    assert_eq!(
        agent_service::SUBSCRIBE,
        "/harness.agent.v1.AgentService/Subscribe"
    );
    let response = SubscribeResponse {
        event: Some(SessionEvent {
            seq: i64::MAX,
            event: Some(Event::SessionUpdated(Default::default())),
            ..Default::default()
        }),
        ..Default::default()
    };
    let bytes = response.encode_to_vec();
    assert_eq!(
        SubscribeResponse::decode(bytes.as_slice()).unwrap(),
        response
    );
}
