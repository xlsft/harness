use crate::describe;
use harness_actions::{
    Call,
    socket::{Frame, Host, Socket},
};
use harness_transport::{
    Client, Error,
    socket::{Message, Socket as Stream},
};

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
    transfer(&mut stream, commands, events, Stream::receive, Stream::send).await;
}

async fn transfer<S>(
    stream: &mut S,
    commands: async_channel::Receiver<Frame>,
    events: async_channel::Sender<Frame>,
    receive: impl AsyncFn(&mut S) -> Result<Message, Error>,
    send: impl AsyncFn(&mut S, Message) -> Result<(), Error>,
) {
    let pump = async {
        // Keep a single undelivered event. Backpressure pauses reads without
        // blocking keys and pointer commands while the renderer catches up.
        let mut delivery = std::pin::pin!(None::<async_channel::Send<'_, Frame>>);
        loop {
            let reading = delivery.is_none();
            tokio::select! {
                command = commands.recv() => {
                    let frame = match command {
                        Ok(Frame::Text(text)) => Message::Text(text.into()),
                        Ok(Frame::Binary(bytes)) => Message::Binary(bytes.into()),
                        Err(_) => break,
                    };
                    if send(stream, frame).await.is_err() { break; }
                }
                event = receive(stream), if reading => {
                    let frame = match event {
                        Ok(Message::Text(text)) => Frame::Text(text.to_string()),
                        Ok(Message::Binary(data)) => Frame::Binary(data.to_vec()),
                        _ => return,
                    };
                    delivery.set(Some(events.send(frame)));
                }
                result = async { delivery.as_mut().as_pin_mut().expect("pending event").await }, if !reading => {
                    if result.is_err() { return; }
                    delivery.set(None);
                }
            }
        }
        // A failed writer cannot accept more commands, but the reader still
        // owns the event already received from the peer.
        commands.close();
        if let Some(pending) = delivery.as_mut().as_pin_mut() {
            let _ = pending.await;
        }
    };
    tokio::select! {
        _ = events.closed() => (),
        _ = pump => (),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        cell::Cell,
        task::{Context, Waker},
    };

    #[test]
    fn input_close_and_write_failure_deliver_the_last_received_event() {
        for fail_write in [false, true] {
            let (input, commands) = async_channel::bounded(1);
            let (events, output) = async_channel::bounded(1);
            events.try_send(Frame::Binary(vec![0])).unwrap();
            let mut stream = ();
            let mut pump = std::pin::pin!(transfer(
                &mut stream,
                commands,
                events,
                async |_| Ok(Message::text("last")),
                async |_, _| Err(Error::Connection),
            ));
            let mut cx = Context::from_waker(Waker::noop());
            assert!(pump.as_mut().poll(&mut cx).is_pending());
            if fail_write {
                input.try_send(Frame::Text("key".into())).unwrap();
            } else {
                input.close();
            }
            assert!(pump.as_mut().poll(&mut cx).is_pending());
            assert!(input.is_closed());
            assert!(matches!(output.try_recv(), Ok(Frame::Binary(_))));
            assert!(pump.as_mut().poll(&mut cx).is_ready());
            assert!(matches!(output.try_recv(), Ok(Frame::Text(text)) if text == "last"));
            assert!(output.is_closed());
        }
    }

    #[test]
    fn full_output_keeps_commands_responsive_and_events_ordered() {
        let (input, commands) = async_channel::bounded(SOCKET_INPUT_FRAMES);
        let (events, output) = async_channel::bounded(SOCKET_OUTPUT_FRAMES);
        let received = Cell::new(0);
        let (sent, writes) = async_channel::bounded(2);
        let mut stream = ();
        let mut pump = std::pin::pin!(transfer(
            &mut stream,
            commands,
            events,
            async |_| {
                let index = received.get();
                received.set(index + 1);
                Ok(Message::binary(vec![index as u8]))
            },
            async |_, message| {
                sent.try_send(message).unwrap();
                Ok(())
            },
        ));

        let mut cx = Context::from_waker(Waker::noop());
        // Poll until the first undeliverable event, without relying on a sleep.
        assert!(pump.as_mut().poll(&mut cx).is_pending());
        assert_eq!(received.get(), SOCKET_OUTPUT_FRAMES + 1);
        input.try_send(Frame::Text("key".into())).unwrap();
        input.try_send(Frame::Binary(vec![1])).unwrap();
        assert!(pump.as_mut().poll(&mut cx).is_pending());
        assert_eq!(writes.try_recv().unwrap(), Message::text("key"));
        assert_eq!(writes.try_recv().unwrap(), Message::binary(vec![1]));
        assert_eq!(received.get(), SOCKET_OUTPUT_FRAMES + 1);
        for index in 0..=SOCKET_OUTPUT_FRAMES {
            let Frame::Binary(bytes) = output.try_recv().unwrap() else {
                panic!("expected binary output");
            };
            assert_eq!(bytes, [index as u8]);
            assert!(pump.as_mut().poll(&mut cx).is_pending());
        }
        drop(output);
        assert!(pump.as_mut().poll(&mut cx).is_ready());
    }
}
