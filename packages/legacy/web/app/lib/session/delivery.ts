// Delivery state of the user's messages and the actions under each one (copy, rewind, fork, cancel, send now).
//
// A message the user typed goes through:
// - queued: waiting in the client's queue (QueueChanged: sent while a turn runs, or behind other messages); a
//   message sent while a question waits also skips that question and starts the next turn after its tool result;
// - held: waiting in the client's queue because the provider is out of usage: it goes out by itself when the limit
//   resets or the session moves to a model of a provider that is fine; Send now tries at once;
// - sending: the SendUserMessage call is in flight;
// - sent (one check): the client accepted it and it waits in no queue, the agent has not taken it yet;
// - read (two checks): the agent took it — its turn started with it or it was injected into the running turn.
//   A UserMessage event carries the frontend ids it took (client_uuids), and every user message of the
//   transcript is read, also after a reload.

import type { SessionState, UserItem, Attachment } from './types'

/** Prefix recognized by the transcript for previous inline command messages. */
export const RAN_PREFIX = '[ran the command] '

/** Encode and recognize user-shared task snapshots across queue delivery and replay. */
export const taskMessage = {
  create(id: string, output: string) {
    return `[TaskOutput ${id}]\n${output}`
  },
  resolve(text: string) {
    const match = /^\[TaskOutput ([\w-]+)\]\n([\s\S]+)$/.exec(text)
    if (match) return { id: match[1], output: match[2]! }
  }
}

export type Delivery = 'queued' | 'held' | 'sending' | 'sent' | 'read'

// A message this browser handed to the client (SendUserMessage), until the stream shows it queued or read.
export interface OutboxEntry {
  id: string
  text: string
  attachments?: Attachment[]
  at: number
  state: 'sending' | 'sent'
}

// One user message bubble that is not in the transcript yet.
export interface PendingMessage {
  // Frontend message id (SendUserMessageRequest.uuid).
  id: string
  text: string
  attachments?: Attachment[]
  delivery: Exclude<Delivery, 'read'>
  // Where it waits: the browser's queue, the client's queue, or handed over (sending / sent).
  where: 'client' | 'outbox'
  at: number
  // 1-based place among the waiting (queued or held) messages, 0 when not waiting.
  position: number
}

// The messages after the transcript, oldest first: the ones handed over and not queued (sending, sent), then the
// client's queue, then the browser's queue (it is sent after the client's).
export function pendingMessages(s: SessionState, outbox: OutboxEntry[] = []): PendingMessage[] {
  const inClient = new Set(s.queue.map(q => q.id))
  const handed = outbox.filter(o => !s.delivered[o.id] && !inClient.has(o.id))
  const sentAt = new Map(outbox.map(o => [o.id, o.at]))
  const waiting = [
    ...s.queue.filter(q => !s.delivered[q.id]).map(q => ({ id: q.id, text: q.text, attachments: q.attachments, held: !!q.held, where: 'client' as const, at: q.at || sentAt.get(q.id) || 0 }))
  ]
  return [
    ...handed.map(o => ({ id: o.id, text: o.text, attachments: o.attachments, delivery: o.state, where: 'outbox' as const, at: o.at, position: 0 })),
    ...waiting.map(({ held, ...q }, i) => ({ ...q, delivery: held ? 'held' as const : 'queued' as const, position: i + 1 }))
  ]
}

// Outbox entries still worth keeping: not read, and not given up (a question answered with the queued messages
// takes them without a UserMessage, see pruneOutbox in the store).
export function liveOutbox(s: SessionState, outbox: OutboxEntry[]): OutboxEntry[] {
  return outbox.filter(o => !s.delivered[o.id])
}

/**
 * @param delivery Current message delivery state.
 * @returns Whether the client can still edit, cancel or expedite this message.
 */
export function isWaiting(delivery: Delivery): boolean {
  return delivery === 'queued' || delivery === 'held'
}

/**
 * @param text Original user message including any interrupt marker.
 * @returns Whether the transcript should render a stop marker instead of a message.
 */
export function isInterruptMarker(text: string): boolean {
  return /^\[Request interrupted by user[^\]]*\]$/.test(text.trim())
}

/**
 * @param item A message already delivered to the transcript.
 * @returns Whether to show the message action row.
 */
export function hasActions(item: UserItem): boolean {
  return !isInterruptMarker(item.text)
}

export type ActionState = 'enabled' | 'disabled' | 'hidden'

export interface MessageActions {
  copy: ActionState
  rewind: ActionState
  fork: ActionState
  cancel: ActionState
  sendNow: ActionState
  // Why Rewind is disabled (its tooltip), empty when it is not.
  rewindHint: string
}

// Which actions a message shows:
// - Copy: always;
// - Rewind: on read messages of a session driven from here, disabled while a turn runs (the client rewinds only
//   an idle session) and on messages not sent yet;
// - Fork: on read and waiting messages (a waiting one forks the whole conversation and puts its text in the
//   fork's composer), disabled while it is being handed over;
// - Cancel and Send now: only on waiting (queued or held) messages.
// A read-only session (another machine's) offers Copy only; `unsupported` (the engine's, SessionMeta.unsupported) takes
// away Rewind and Fork.
export function messageActions(delivery: Delivery, ctx: { busy: boolean, readOnly: boolean, unsupported?: string[] }): MessageActions {
  const queued = isWaiting(delivery)
  const read = delivery === 'read'
  if (ctx.readOnly) return { copy: 'enabled', rewind: 'hidden', fork: 'hidden', cancel: 'hidden', sendNow: 'hidden', rewindHint: '' }
  const rewindHint = !read ? 'Not sent yet' : ctx.busy ? 'Stop the turn to rewind' : ''
  return {
    copy: 'enabled',
    rewind: ctx.unsupported?.includes('rewind') ? 'hidden' : rewindHint ? 'disabled' : 'enabled',
    fork: ctx.unsupported?.includes('fork') ? 'hidden' : read || queued ? 'enabled' : 'disabled',
    cancel: queued ? 'enabled' : 'hidden',
    sendNow: queued ? 'enabled' : 'hidden',
    rewindHint
  }
}
