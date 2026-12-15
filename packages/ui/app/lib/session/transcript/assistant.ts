import type { AssistantDelta, AssistantMessage } from '~/gen/harness/agent/v1/agent_pb'
import type { AssistantItem, SessionState, TranscriptItem } from '../types'
import { transcriptItems } from './items'

type Transcript = Pick<SessionState, 'items' | 'index' | 'thinkingStartedAt' | 'toolOwners' | 'turnModel'>

function stopThinking(state: Transcript, messageId: string) {
  if (state.thinkingStartedAt[messageId] === undefined) return
  const { [messageId]: started, ...remaining } = state.thinkingStartedAt
  state.thinkingStartedAt = remaining
  return started
}

function assistantId(row: TranscriptItem) {
  if (row.kind === 'assistant') return row.id
  if (row.kind === 'tool' && row.messageId) return row.messageId
}

/** Project ephemeral fragments and complete assistant messages onto the same indexed rows. */
export const assistantMessages = {
  /**
   * @param state Current transcript and turn model.
   * @param fragment One ephemeral event, including its content block index.
   * @param at Event timestamp in milliseconds.
   * @returns Whether this fragment contributed visible text or thinking.
   */
  appendDelta(state: Transcript, { messageId, index, delta }: AssistantDelta, at: number): boolean {
    if (delta.case !== 'text' && delta.case !== 'thinking') return false
    const item: AssistantItem = transcriptItems.find(state, 'assistant', messageId) ?? transcriptItems.append(state, {
      kind: 'assistant', id: messageId, model: state.turnModel, blocks: [], streaming: true, toolUseIds: []
    })
    item.streaming = true
    const type = delta.case
    let block = item.blocks.find(candidate => candidate.idx === index && candidate.type === type)
    if (!block) {
      const started = stopThinking(state, messageId)
      const previous = item.blocks.at(-1)
      if (started !== undefined && previous?.type === 'thinking') previous.durationMs = Math.max(0, at - started)
      if (type === 'thinking') state.thinkingStartedAt[messageId] = at
      item.blocks.push({ type, text: '', idx: index })
      block = item.blocks.at(-1)!
    }
    block.text += delta.value
    return true
  },

  /**
   * @param state Transcript receiving the durable snapshot, with or without preceding deltas.
   * @param message Complete blocks and tool calls in server order.
   */
  finalize(state: Transcript, { messageId, model, content }: AssistantMessage) {
    const existing = transcriptItems.find(state, 'assistant', messageId)
    const blocks: AssistantItem['blocks'] = []
    const toolUseIds: string[] = []
    for (const [index, { block }] of content.entries()) {
      if (block.case === 'toolUse') toolUseIds.push(block.value.id)
      if (block.case === 'text' && block.value.text) blocks.push({ type: 'text', text: block.value.text })
      if (block.case === 'thinking') {
        const durationMs = existing?.blocks.find(candidate => candidate.type === 'thinking' && candidate.idx === index)?.durationMs
        blocks.push({ type: 'thinking', text: block.value.thinking, ...(durationMs === undefined ? {} : { durationMs }) })
      }
    }
    // Tool-only messages own calls even though they never need a visible row.
    for (const id of toolUseIds) state.toolOwners[id] = { messageId, count: toolUseIds.length }
    stopThinking(state, messageId)
    if (!blocks.length) {
      if (existing) transcriptItems.remove(state, 'assistant', messageId)
      return
    }
    const snapshot: AssistantItem = { kind: 'assistant', id: messageId, model, blocks, streaming: false, toolUseIds }
    if (existing) Object.assign(existing, snapshot)
    else transcriptItems.append(state, snapshot)
  },

  /**
   * @param state Transcript after a conversation rewind.
   * @param removed Discarded rows, including calls that represent a tool-only message.
   */
  discard(state: Transcript, removed: TranscriptItem[]) {
    if (!removed.length) return
    const discarded = new Set(removed.map(assistantId))
    // A group can straddle the checkpoint when one call starts later than its siblings.
    for (const row of state.items) discarded.delete(assistantId(row))
    state.toolOwners = Object.fromEntries(Object.entries(state.toolOwners).filter(([, owner]) => !discarded.has(owner.messageId)))
    state.thinkingStartedAt = Object.fromEntries(Object.entries(state.thinkingStartedAt).filter(([id]) => !discarded.has(id)))
  },

  /**
   * @param state Current transcript with its tool ownership index.
   * @param toolUseId Identifier from a tool start event.
   * @returns The requesting message and its call count, or a standalone call.
   */
  resolveToolOwner(state: Transcript, toolUseId: string) {
    const owner = state.toolOwners[toolUseId]
    if (owner) return owner
    for (let i = state.items.length - 1; i >= 0; i--) {
      const item = state.items[i]!
      if (item.kind === 'assistant' && item.toolUseIds.includes(toolUseId)) return { messageId: item.id, count: item.toolUseIds.length }
    }
    return { messageId: '', count: 1 }
  }
}
