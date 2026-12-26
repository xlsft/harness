use async_channel::Sender;
use harness_actions::Update;
use harness_session::{Apply, Session};
use harness_transport::{Client, Error, Subscription};
use harness_wire::harness::agent::v1::SubscribeResponse;
use std::{
    sync::{Arc, RwLock},
    time::Duration,
};
use tokio::time::{Instant, sleep, sleep_until};

const RETRY_LIMIT: u32 = 4;
const STABLE_CONNECTION: Duration = Duration::from_secs(15);
const REDRAW_INTERVAL: Duration = Duration::from_millis(16);
const BATCH_LIMIT: usize = 128;

pub(super) type Shared = Arc<RwLock<Session>>;

pub(super) async fn follow(
    client: Client,
    session: Shared,
    updates: Sender<Update>,
) -> Result<(), Error> {
    let mut recovery = Recovery::default();
    let mut request = session.write().map_err(|_| Error::Protocol)?.subscribe();
    loop {
        let result = match client.subscribe(request).await {
            Ok(stream) => consume(stream, &session, &updates, &mut recovery).await,
            Err(error) => Err(error),
        };
        let Err(error) = result else { return Ok(()) };
        let failed_at = Instant::now();
        // Invalidate mutations before exposing the last partial batch or sleeping.
        request = session.write().map_err(|_| Error::Protocol)?.subscribe();
        if updates
            .send(Update::Session(session.clone()))
            .await
            .is_err()
        {
            return Ok(());
        }
        sleep(recovery.retry(error, failed_at)?).await;
    }
}

#[derive(Default)]
struct Recovery {
    failures: u32,
    live_since: Option<Instant>,
}

impl Recovery {
    fn retry(&mut self, error: Error, now: Instant) -> Result<Duration, Error> {
        // A server that sends a valid snapshot then immediately closes must not retry forever.
        if self
            .live_since
            .take()
            .is_some_and(|at| now.duration_since(at) >= STABLE_CONNECTION)
        {
            self.failures = 0;
        }
        if !error.is_retryable() || self.failures >= RETRY_LIMIT {
            return Err(error);
        }
        let delay = Duration::from_secs(1 << self.failures);
        self.failures += 1;
        Ok(delay)
    }
}

async fn consume(
    mut stream: Subscription,
    session: &Shared,
    updates: &Sender<Update>,
    recovery: &mut Recovery,
) -> Result<(), Error> {
    let mut batch = Batch::default();
    loop {
        // Keep the same read alive across a redraw so the heartbeat deadline cannot restart.
        let next = stream.next();
        tokio::pin!(next);
        let frame = if let Some(deadline) = batch.deadline {
            tokio::select! {
                biased;
                _ = sleep_until(deadline) => {
                    batch.publish(session, updates).await?;
                    next.await?
                }
                frame = &mut next => frame?,
            }
        } else {
            next.await?
        };
        let Some(frame) = frame else {
            {
                let data = session.read().map_err(|_| Error::Protocol)?;
                finish(&data)?;
            }
            return batch.publish(session, updates).await;
        };
        let flush = {
            let mut data = session.write().map_err(|_| Error::Protocol)?;
            batch.apply(&mut data, frame, recovery)?
        };
        if flush {
            batch.publish(session, updates).await?;
        }
    }
}

fn finish(data: &Session) -> Result<(), Error> {
    if data.ended()
        || (data.caught_up()
            && data
                .info()
                .is_some_and(|info| info.remote && !info.remote_controllable))
    {
        return Ok(());
    }
    Err(Error::Connection)
}

#[derive(Default)]
struct Batch {
    pending: usize,
    deadline: Option<Instant>,
}

impl Batch {
    fn apply(
        &mut self,
        data: &mut Session,
        frame: SubscribeResponse,
        recovery: &mut Recovery,
    ) -> Result<bool, Error> {
        let snapshot = frame.session.is_some();
        let live = data.caught_up();
        match data.apply(frame) {
            Apply::Duplicate => return Ok(false),
            Apply::ReplayRequired => return Err(Error::Connection),
            Apply::Control if !snapshot => return Ok(false),
            Apply::Control | Apply::Applied => {}
        }
        let caught_up = !live && data.caught_up();
        if caught_up {
            recovery.live_since = Some(Instant::now());
        }
        self.pending += 1;
        self.deadline
            .get_or_insert_with(|| Instant::now() + REDRAW_INTERVAL);
        Ok(caught_up || data.ended() || self.pending >= BATCH_LIMIT)
    }

    async fn publish(&mut self, session: &Shared, updates: &Sender<Update>) -> Result<(), Error> {
        if self.pending == 0 {
            return Ok(());
        }
        updates
            .send(Update::Session(session.clone()))
            .await
            .map_err(|_| Error::Connection)?;
        *self = Self::default();
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_wire::harness::agent::v1::{SessionEvent, SessionInfo, session_event::Event};

    fn event(seq: i64) -> SubscribeResponse {
        SubscribeResponse {
            event: Some(SessionEvent {
                session_id: "s".into(),
                seq,
                event: Some(Event::Notice(Default::default())),
                ..Default::default()
            }),
            ..Default::default()
        }
    }

    fn snapshot(log: &str, remote: bool) -> SubscribeResponse {
        SubscribeResponse {
            session: Some(SessionInfo {
                id: "s".into(),
                remote,
                ..Default::default()
            }),
            log_id: log.into(),
            ..Default::default()
        }
    }

    #[tokio::test]
    async fn coalesces_only_redraws_and_skips_heartbeats() {
        let mut data = Session::new("s");
        let mut batch = Batch::default();
        let mut recovery = Recovery::default();
        for seq in 1..=BATCH_LIMIT {
            assert_eq!(
                batch.apply(&mut data, event(seq as i64), &mut recovery),
                Ok(seq == BATCH_LIMIT)
            );
        }
        let session = Arc::new(RwLock::new(data));
        let (updates, receiver) = async_channel::bounded(1);
        batch.publish(&session, &updates).await.unwrap();
        assert!(batch.deadline.is_none());
        let Update::Session(shared) = receiver.try_recv().unwrap() else {
            panic!("expected redraw")
        };
        let mut data = shared.write().unwrap();
        assert_eq!(data.events().len(), BATCH_LIMIT);
        assert_eq!(
            batch.apply(&mut data, Default::default(), &mut recovery),
            Ok(false)
        );
        assert!(batch.deadline.is_none());
        assert_eq!(
            batch.apply(&mut data, snapshot("", false), &mut recovery),
            Ok(true)
        );
    }

    #[test]
    fn resumes_only_applied_frames_and_resets_a_changed_log() {
        let mut data = Session::new("s");
        let mut batch = Batch::default();
        let mut recovery = Recovery::default();
        batch
            .apply(&mut data, snapshot("a", false), &mut recovery)
            .unwrap();
        batch.apply(&mut data, event(1), &mut recovery).unwrap();
        assert_eq!(
            batch.apply(&mut data, event(3), &mut recovery),
            Err(Error::Connection)
        );
        assert_eq!(data.subscribe().after_seq, 1);
        assert!(!data.writable());
        assert_eq!(batch.apply(&mut data, event(1), &mut recovery), Ok(false));
        batch.apply(&mut data, event(2), &mut recovery).unwrap();
        assert_eq!(data.events().len(), 2);
        assert_eq!(
            batch.apply(&mut data, snapshot("b", false), &mut recovery),
            Err(Error::Connection)
        );
        assert!(data.events().is_empty());
        assert!(!data.writable());
        assert_eq!(data.subscribe().after_seq, 0);
    }

    #[test]
    fn clean_eof_requires_a_closed_session_or_a_fresh_read_only_snapshot() {
        let mut data = Session::new("s");
        data.apply(snapshot("a", false));
        assert_eq!(finish(&data), Err(Error::Connection));
        data.apply(snapshot("a", true));
        assert_eq!(finish(&data), Ok(()));
        data.subscribe();
        assert_eq!(finish(&data), Err(Error::Connection));
        let mut end = event(1);
        end.event.as_mut().unwrap().event = Some(Event::SessionEnded(Default::default()));
        data.apply(end);
        assert_eq!(finish(&data), Ok(()));
    }

    #[test]
    fn short_reconnects_exhaust_the_budget_but_a_stable_snapshot_restores_it() {
        let mut data = Session::new("s");
        let mut recovery = Recovery::default();
        for seconds in [1, 2, 4, 8] {
            data.subscribe();
            Batch::default()
                .apply(&mut data, snapshot("a", false), &mut recovery)
                .unwrap();
            assert_eq!(
                recovery.retry(Error::Connection, Instant::now()),
                Ok(Duration::from_secs(seconds))
            );
        }
        assert_eq!(
            recovery.retry(Error::Timeout, Instant::now()),
            Err(Error::Timeout)
        );
        data.subscribe();
        Batch::default()
            .apply(&mut data, snapshot("a", false), &mut recovery)
            .unwrap();
        assert_eq!(
            recovery.retry(Error::Timeout, Instant::now() + STABLE_CONNECTION),
            Ok(Duration::from_secs(1))
        );
        assert_eq!(
            recovery.retry(Error::Unauthenticated, Instant::now()),
            Err(Error::Unauthenticated)
        );
    }
}
