// A session must never stay "working" when nothing runs on the client: a stream that dies silently, a client
// restarted mid-turn, an interrupt with nothing to stop, a stream that misses the end of a turn.

import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionStatus, type SessionEvent, type SessionInfo } from '~/gen/harness/agent/v1/agent_pb'
import { createSessionState, sessionMeta } from '~/lib/session/reducer'
import { EventBuilder, sessionInfo } from '~~/modules/rpc/runtime/events'
import { MockTransport } from '~~/modules/rpc/runtime/mock'
import type { SubscribeHandlers } from '~~/modules/rpc/runtime/types'
import { INTERRUPT_SETTLE_MS, RECONCILE_MS, STALL_MS, useSessionStore } from '~/stores/session.store'

vi.mock('vue', () => ({ markRaw: <T>(v: T) => v, toRaw: <T>(v: T) => v }))

const ID = 's1'
const T0 = Date.parse('2026-11-03T12:00:00Z')

interface Stream {
  afterSeq: number
  h: SubscribeHandlers
  closed: boolean
}

// A client whose streams the test drives by hand.
class FakeClient extends MockTransport {
  streams: Stream[] = []
  status = SessionStatus.WORKING
  live = true
  interruptReply: { idle: boolean } | Error = { idle: false }
  resumed = 0

  info(status = this.status): SessionInfo {
    return sessionInfo({ id: ID, cwd: '/p', title: 'T', model: 'm', status })
  }

  override subscribe(_id: string, afterSeq: number, h: SubscribeHandlers) {
    const s: Stream = { afterSeq, h, closed: false }
    this.streams.push(s)
    return () => {
      s.closed = true
    }
  }

  override async listSessions() {
    return [this.info()]
  }

  override async createSession() {
    this.resumed += 1
    this.live = true
    return this.info()
  }

  override async interrupt() {
    if (this.interruptReply instanceof Error) throw this.interruptReply
    return this.interruptReply
  }

  get last() {
    return this.streams[this.streams.length - 1]!
  }

  // A stream of log `logId`: the log id, the replayed events after its afterSeq, the live session.
  serve(s: Stream, logId: string, history: SessionEvent[], status = this.status) {
    s.h.onControl?.({ logId })
    for (const ev of history) if (Number(ev.seq) > s.afterSeq) s.h.onEvent(ev)
    s.h.onControl?.({ logId, session: this.info(status) })
  }
}

function turn(b: EventBuilder, body = 'Команда `echo hello` выполнена,') {
  b.sessionUpdated(sessionInfo({ id: ID, cwd: '/p', title: 'T', model: 'm', status: SessionStatus.IDLE }))
  b.user('u1', 'run echo hello')
  b.turnStarted('u1', 'm')
  b.toolStarted('t1', 'Bash', { command: 'echo hello' }, 'Bash echo hello')
  b.toolFinished('t1', { output: 'hello' })
  b.delta('m2', 0, 'text', body)
}

function setup() {
  setActivePinia(createPinia())
  const store = useSessionStore()
  const client = new FakeClient({ tick: 0 })
  store.transport = client
  store.sessions[ID] = createSessionState(ID, sessionMeta(client.info(SessionStatus.IDLE)))
  store.order = [ID]
  return { store, client }
}

const s = (store: ReturnType<typeof useSessionStore>) => store.sessions[ID]!

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('session replay', () => {
  it('holds history across heartbeats and publishes it with the live status', () => {
    const { store, client } = setup()
    store.open(ID)
    const stream = client.last.h
    const history = new EventBuilder(ID, T0)
    turn(history)
    stream.onControl?.({ logId: 'log_a' })
    for (const event of history.events) stream.onEvent(event)
    stream.onControl?.({ logId: 'log_a' })
    expect(s(store)).toMatchObject({ loading: true, items: [], lastSeq: 0 })

    stream.onControl?.({ logId: 'log_a', session: client.info(SessionStatus.IDLE) })
    expect(s(store)).toMatchObject({ loading: false, meta: { status: 'idle' }, lastSeq: Number(history.events.at(-1)!.seq) })
    expect(s(store).items.filter(item => item.kind === 'user')).toHaveLength(1)
    store.$dispose()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('publishes a slow replay at the deadline without pacing the rest of its history', () => {
    const { store, client } = setup()
    store.open(ID)
    const stream = client.last.h
    const history = new EventBuilder(ID, T0)
    turn(history)
    stream.onControl?.({ logId: 'log_a' })
    for (const event of history.events.slice(0, -1)) stream.onEvent(event)
    vi.advanceTimersByTime(19_999)
    expect(s(store).loading).toBe(true)
    vi.advanceTimersByTime(1)
    expect(s(store).loading).toBe(false)
    const delta = history.events.at(-1)!
    stream.onEvent(delta)
    expect(s(store).lastSeq).toBe(Number(delta.seq))
    store.$dispose()
  })

  it('keeps a replaced replay from publishing over a new event log', () => {
    const { store, client } = setup()
    store.open(ID)
    const stale = client.last.h
    stale.onControl?.({ logId: 'log_a' })
    const old = new EventBuilder(ID, T0)
    old.user('old', 'old message')
    stale.onEvent(old.events[0]!)
    stale.onControl?.({ logId: 'log_b' })
    expect(client.last.afterSeq).toBe(0)
    client.serve(client.last, 'log_b', [])
    stale.onControl?.({ logId: 'log_a', session: client.info() })
    stale.onEnd?.()
    vi.advanceTimersByTime(20_000)
    expect(s(store)).toMatchObject({ logId: 'log_b', items: [], loading: false })
    store.$dispose()
  })
})

describe('stream liveness', () => {
  it('reopens a stream whose tail never arrived and catches up from lastSeq', async () => {
    const { store, client } = setup()
    store.open(ID)
    const b = new EventBuilder(ID, T0)
    turn(b)
    client.serve(client.last, 'log_a', b.events, SessionStatus.WORKING)
    expect(store.isBusy(ID)).toBe(true)
    const seen = s(store).lastSeq
    // The final message and TurnFinished are published, but this stream never delivers them.
    b.assistant('m2', 'm', [{ text: 'Команда `echo hello` выполнена, вывод: `hello`.' }])
    b.turnFinished('success')
    b.sessionUpdated(client.info(SessionStatus.IDLE))
    client.status = SessionStatus.IDLE

    vi.advanceTimersByTime(STALL_MS - 1000)
    expect(client.streams).toHaveLength(1)
    vi.advanceTimersByTime(2000)
    expect(client.streams).toHaveLength(2)
    expect(client.streams[0]!.closed).toBe(true)
    expect(client.last.afterSeq).toBe(seen)
    client.serve(client.last, 'log_a', b.events)
    expect(s(store).meta.status).toBe('idle')
    expect(s(store).turnStartedAt).toBe(0)
    const msg = s(store).items.find(i => i.kind === 'assistant')
    expect(msg).toMatchObject({ streaming: false, blocks: [{ text: 'Команда `echo hello` выполнена, вывод: `hello`.' }] })
  })

  it('keeps a stream that beats, and does not watch one that never sent control messages', () => {
    const { store, client } = setup()
    store.open(ID)
    client.serve(client.last, 'log_a', [])
    for (let i = 0; i < 5; i++) {
      vi.advanceTimersByTime(15_000)
      client.last.h.onControl?.({ logId: 'log_a' })
    }
    expect(client.streams).toHaveLength(1)

    // An older client: events only, no heartbeats; silence proves nothing.
    store.restartStream(ID)
    expect(client.streams).toHaveLength(2)
    vi.advanceTimersByTime(STALL_MS * 3)
    expect(client.streams).toHaveLength(2)
  })

  it('retries a broken stream with backoff and takes the live status after the replay', async () => {
    const { store, client } = setup()
    store.open(ID)
    const b = new EventBuilder(ID, T0)
    turn(b)
    client.serve(client.last, 'log_a', b.events, SessionStatus.WORKING)
    client.last.h.onError?.(new Error('[unavailable] Failed to fetch'))
    expect(s(store).meta.status).toBe('waiting_for_connection')
    vi.advanceTimersByTime(1000)
    expect(client.streams).toHaveLength(2)
    // The turn kept running meanwhile.
    client.serve(client.last, 'log_a', b.events, SessionStatus.WORKING)
    expect(s(store).meta.status).toBe('working')
  })
})

describe('subscription boundaries', () => {
  it('does not register an already completed snapshot', () => {
    const { store, client } = setup()
    const subscribe = vi.spyOn(client, 'subscribe').mockImplementation((_id, _after, handlers) => {
      handlers.onEnd?.()
      return vi.fn()
    })

    store.subscribe(ID)
    expect(store.unsubscribers[ID]).toBeUndefined()
    store.subscribe(ID)
    expect(subscribe).toHaveBeenCalledTimes(2)
    store.$dispose()
  })

  it('keeps the replacement when a transport reports a new log before returning its stop handle', () => {
    const { store, client } = setup()
    s(store).logId = 'previous'
    const stop = vi.fn()
    vi.spyOn(client, 'subscribe').mockImplementationOnce((_id, _after, handlers) => {
      handlers.onControl?.({ logId: 'replacement' })
      return stop
    })

    store.open(ID)
    expect(stop).toHaveBeenCalledTimes(1)
    expect(client.last.closed).toBe(false)
    store.$dispose()
    expect(client.last.closed).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('drains paced events before choosing the retry cursor', () => {
    const { store, client } = setup()
    store.open(ID)
    client.serve(client.last, 'log_a', [])
    const live = new EventBuilder(ID, T0)
    live.toolStarted('pending', 'Bash', { command: 'pwd' }, 'Bash pwd')
    const event = live.events[0]!
    client.last.h.onEvent(event)
    expect(s(store).lastSeq).toBe(0)

    client.last.h.onError?.(new Error('connection reset'))
    expect(s(store).lastSeq).toBe(Number(event.seq))
    expect(store.unsubscribers[ID]).toBeUndefined()
    vi.advanceTimersByTime(1000)
    expect(client.last.afterSeq).toBe(Number(event.seq))
    store.$dispose()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('accepts in-flight events only while the trimmed stream still owns its snapshot', () => {
    const { store, client } = setup()
    store.open(ID)
    const old = client.last
    client.serve(old, 'log_a', [], SessionStatus.IDLE)
    store.currentId = 'other'
    store.trimStreams()
    expect(old.closed).toBe(true)

    const history = new EventBuilder(ID, T0)
    history.user('accepted', 'Original log')
    old.h.onEvent(history.events[0]!)
    expect(s(store).items).toMatchObject([{ id: 'accepted' }])

    // This paced event is still queued when the client starts another log.
    history.toolStarted('pending', 'Bash', { command: 'pwd' }, 'Bash pwd')
    old.h.onEvent(history.events[1]!)
    store.open(ID)
    client.last.h.onControl?.({ logId: 'log_b' })
    client.serve(client.last, 'log_b', [])
    vi.advanceTimersByTime(1000)
    expect(s(store)).toMatchObject({ logId: 'log_b', items: [], lastSeq: 0 })

    history.user('late', 'Late event')
    old.h.onEvent(history.events[2]!)
    expect(s(store)).toMatchObject({ logId: 'log_b', items: [], lastSeq: 0 })
    store.$dispose()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('discards paced and late events when replacing the stream', () => {
    const { store, client } = setup()
    store.open(ID)
    const old = client.last
    client.serve(old, 'log_a', [])
    const live = new EventBuilder(ID, T0)
    live.toolStarted('pending', 'Bash', { command: 'pwd' }, 'Bash pwd')
    old.h.onEvent(live.events[0]!)

    store.restartStream(ID)
    expect(old.closed).toBe(true)
    expect(client.last.afterSeq).toBe(0)
    client.serve(client.last, 'log_a', [])
    const stop = store.unsubscribers[ID]
    live.turnFinished('success')
    old.h.onEvent(live.events[1]!)
    old.h.onError?.(new Error('connection reset'))
    old.h.onEnd?.()
    vi.advanceTimersByTime(1000)
    expect(s(store)).toMatchObject({ items: [], lastSeq: 0, meta: { status: 'working' } })
    expect(store.unsubscribers[ID]).toBe(stop)
    expect(store.error).toBe('')
    expect(client.streams).toHaveLength(2)
    store.$dispose()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('client restarted mid-turn', () => {
  it('resumes the session, drops the old log and shows the lost turn interrupted', async () => {
    const { store, client } = setup()
    store.open(ID)
    const b = new EventBuilder(ID, T0)
    turn(b)
    client.serve(client.last, 'log_a', b.events, SessionStatus.WORKING)
    const oldSeq = s(store).lastSeq

    // The process goes away: the stream breaks, the new one finds the session not open.
    client.last.h.onError?.(new Error('[unavailable] connection refused'))
    vi.advanceTimersByTime(1000)
    client.status = SessionStatus.IDLE
    client.last.h.onError?.(new Error('[not_found] session s1 is not open; call CreateSession first'))
    await vi.waitFor(() => expect(client.resumed).toBe(1))
    // The resumed session is idle at once, before its stream says anything.
    expect(s(store).meta.status).toBe('idle')
    expect(s(store).turnStartedAt).toBe(0)
    expect(client.last.afterSeq).toBe(oldSeq)

    // The new process replays the transcript in a new log, with the lost turn ended as interrupted.
    const r = new EventBuilder(ID, T0)
    r.user('u1', 'run echo hello')
    r.turnStarted('u1', 'm')
    r.toolStarted('t1', 'Bash', { command: 'echo hello' }, 'Bash echo hello')
    r.toolFinished('t1', { output: 'hello' })
    r.turnFinished('interrupted')
    r.sessionUpdated(client.info(SessionStatus.IDLE))
    const stale = client.last
    stale.h.onControl?.({ logId: 'log_b' })
    expect(stale.closed).toBe(true)
    expect(client.last.afterSeq).toBe(0)
    client.serve(client.last, 'log_b', r.events)
    expect(s(store).logId).toBe('log_b')
    expect(s(store).items.filter(i => i.kind === 'user')).toHaveLength(1)
    expect(s(store).items.find(i => i.kind === 'turn')).toMatchObject({ result: 'interrupted' })
    expect(s(store).meta.status).toBe('idle')
  })

  it('trusts the live status over a replay that ends with an open turn', () => {
    const { store, client } = setup()
    store.open(ID)
    const b = new EventBuilder(ID, T0)
    turn(b)
    client.serve(client.last, 'log_a', b.events, SessionStatus.IDLE)
    expect(s(store).meta.status).toBe('idle')
    expect(s(store).turnStartedAt).toBe(0)
    expect(s(store).items.find(i => i.kind === 'assistant')).toMatchObject({ streaming: false })
  })
})

describe('Stop', () => {
  function busy() {
    const ctx = setup()
    ctx.store.open(ID)
    const b = new EventBuilder(ID, T0)
    turn(b)
    ctx.client.serve(ctx.client.last, 'log_a', b.events, SessionStatus.WORKING)
    return ctx
  }

  it('settles the turn when the client says nothing was running', async () => {
    const { store, client } = busy()
    client.interruptReply = { idle: true }
    await store.interrupt(ID)
    expect(s(store).meta.status).toBe('idle')
    expect(s(store).turnStartedAt).toBe(0)
  })

  it('settles the turn when the session is not live on the client', async () => {
    const { store, client } = busy()
    client.interruptReply = new Error('[not_found] session s1 is not open; call CreateSession first')
    await store.interrupt(ID)
    expect(s(store).meta.status).toBe('idle')
    expect(store.error).toBe('')
  })

  it('reopens the stream when the turn does not end after Stop', async () => {
    const { store, client } = busy()
    await store.interrupt(ID)
    expect(client.streams).toHaveLength(1)
    vi.advanceTimersByTime(INTERRUPT_SETTLE_MS + 10)
    expect(client.streams).toHaveLength(2)
    client.serve(client.last, 'log_a', [], SessionStatus.IDLE)
    expect(s(store).meta.status).toBe('idle')
  })
})

describe('list reconciliation', () => {
  it('reopens a stream that shows a running turn the client lists as idle', async () => {
    const { store, client } = setup()
    store.open(ID)
    const b = new EventBuilder(ID, T0)
    turn(b)
    client.serve(client.last, 'log_a', b.events, SessionStatus.WORKING)
    client.status = SessionStatus.IDLE
    await store.refreshList()
    expect(client.streams).toHaveLength(1)
    vi.advanceTimersByTime(RECONCILE_MS + 10)
    await store.refreshList()
    expect(client.streams).toHaveLength(2)
    client.serve(client.last, 'log_a', [])
    expect(s(store).meta.status).toBe('idle')
  })

  it('leaves a stream alone while the list agrees', async () => {
    const { store, client } = setup()
    store.open(ID)
    client.serve(client.last, 'log_a', [], SessionStatus.WORKING)
    for (let i = 0; i < 4; i++) {
      await store.refreshList()
      vi.advanceTimersByTime(RECONCILE_MS)
    }
    expect(client.streams).toHaveLength(1)
  })
})

describe('live event pacing', () => {
  it('batches a tool burst but never delays TurnFinished', () => {
    const { store, client } = setup()
    store.open(ID)
    const history = new EventBuilder(ID, T0)
    turn(history)
    client.serve(client.last, 'log_a', history.events, SessionStatus.WORKING)
    const baseline = s(store).items.filter(i => i.kind === 'tool').length

    const b = new EventBuilder(ID, T0 + 10_000, 100)
    b.turnStarted('live', 'model')
    client.last.h.onEvent(b.events[0]!)
    for (let i = 0; i < 10; i++) b.toolStarted(`live-t${i}`, `bash ${i}`, 'Bash', {})
    for (const event of b.events.slice(1)) client.last.h.onEvent(event)
    expect(s(store).items.filter(i => i.kind === 'tool')).toHaveLength(baseline)

    b.turnFinished(1, 0)
    client.last.h.onEvent(b.events.at(-1)!)
    expect(s(store).items.filter(i => i.kind === 'tool')).toHaveLength(baseline + 10)
    expect(s(store).lastSeq).toBe(Number(b.events.at(-1)!.seq))
  })
})
