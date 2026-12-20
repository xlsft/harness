import { CHAT_REACTIONS } from '../../../../../shared/reactions'
import { SendUserMessageRequest_Delivery as Delivery, type SessionEvent } from '~/gen/harness/agent/v1/agent_pb'
import type { SessionTransport } from '~~/modules/rpc/runtime/types'
import { attachmentFiles, blockAttachments, messageContent, type OutgoingAttachment } from './attachments'
import { liveOutbox, type OutboxEntry } from './delivery'
import type { SessionState } from './types'

/**
 * Create per-window message state keyed by session.
 * @returns Pending deliveries and drafts for the composer to consume.
 */
export function createOutboxState() {
  return {
    outbox: {} as Record<string, OutboxEntry[]>,
    draftFiles: {} as Record<string, File[]>,
    drafts: {} as Record<string, string>
  }
}

type Owner = ReturnType<typeof createOutboxState> & {
  sessions: Record<string, SessionState>
  transport: Pick<SessionTransport, 'sendReaction' | 'sendUserMessage' | 'removeQueuedMessage'> | null
  subscribe(id: string): void
}

function discard(owner: Owner, id: string, uuid: string) {
  owner.outbox[id] = (owner.outbox[id] ?? []).filter(entry => entry.id !== uuid)
}

const queue = {
  async deliver(id: string, uuid: string, text: string, delivery: Delivery, attachments?: OutgoingAttachment[]) {
    if (!this.transport) return
    const box = this.outbox[id] ?? (this.outbox[id] = [])
    box.push({
      id: uuid,
      text,
      ...(attachments?.length && { attachments: blockAttachments(messageContent('', attachments)) }),
      at: Date.now(),
      state: 'sending'
    })
    try {
      if (attachments?.length) await this.transport.sendUserMessage(id, uuid, text, delivery, attachments)
      else await this.transport.sendUserMessage(id, uuid, text, delivery)
      // The stream may already have acknowledged this message while the request was in flight.
      const entry = this.outbox[id]?.find(item => item.id === uuid)
      if (entry) entry.state = 'sent'
    } catch (error) {
      discard(this, id, uuid)
      throw error
    }
  },

  async removeQueued(id: string, queuedId: string, restore = false) {
    const message = this.sessions[id]?.queue.find(item => item.id === queuedId)
    if (!message || !this.transport) return false
    const files = restore ? await attachmentFiles(message.attachments ?? []) : []
    if (!await this.transport.removeQueuedMessage(id, queuedId)) return false

    discard(this, id, queuedId)
    if (restore) {
      const existing = this.drafts[id] ?? ''
      this.drafts[id] = existing && message.text ? `${existing}\n${message.text}` : existing || message.text
      if (files.length) this.draftFiles[id] = [...(this.draftFiles[id] ?? []), ...files]
    }
    return true
  }
} satisfies ThisType<Owner>

/**
 * Define session actions for outgoing messages and their stream acknowledgements.
 * @param newUuid Allocate a client ID for each new message. Queued messages retain their ID.
 * @returns Actions bound by the session store to its live state and connection.
 */
export function defineOutboxActions(newUuid: () => string) {
  return {
    ...queue,

    async react(id: string, turn: string, emoji: string) {
      if (!this.transport) throw new Error('not connected')
      if (!/^turn[1-9]\d*$/.test(turn) || !Object.hasOwn(CHAT_REACTIONS, emoji)) return
      this.subscribe(id)
      await this.transport.sendReaction(id, newUuid(), BigInt(turn.slice(4)), emoji, CHAT_REACTIONS[emoji as keyof typeof CHAT_REACTIONS])
    },

    async send(id: string, text: string, attachments?: OutgoingAttachment[], uuid?: string) {
      const body = text.trim()
      if (!body && !attachments?.length) return
      if (!this.transport) {
        if (uuid) throw new Error('not connected')
        return
      }
      // A background session also needs a stream for the turn this starts.
      this.subscribe(id)
      await this.deliver(id, uuid ?? newUuid(), body, Delivery.QUEUE, attachments)
    },

    async sendNow(id: string, queuedId: string) {
      const message = this.sessions[id]?.queue.find(item => item.id === queuedId)
      if (!message || !this.transport) return
      this.subscribe(id)
      await this.transport.sendUserMessage(id, message.id, message.text, Delivery.NOW)
    },

    async editQueued(id: string, queuedId: string) {
      await this.removeQueued(id, queuedId, true)
    },

    pruneOutbox(id: string, event: SessionEvent) {
      const box = this.outbox[id]
      const session = this.sessions[id]
      if (!box?.length || !session) return
      let kept = liveOutbox(session, box)
      // Answering a question with queued messages consumes them without a UserMessage event.
      if (event.event.case === 'questionResolved') {
        kept = kept.filter(entry => entry.state === 'sending' || session.queue.some(item => item.id === entry.id))
      }
      if (kept.length !== box.length) this.outbox[id] = kept
    }
  } satisfies ThisType<Owner & typeof queue>
}
