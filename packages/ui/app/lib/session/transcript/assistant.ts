import type { AssistantDelta, AssistantMessage } from '~/gen/harness/agent/v1/agent_pb'
import type { AssistantItem, SessionState } from '../types'
import { transcriptItems } from './items'

type Transcript = Pick<SessionState, 'items' | 'index' | 'thinkingStartedAt' | 'toolOwners' | 'turnModel'>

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
      item.blocks.push({ type, text: '', idx: index })
      block = item.blocks.at(-1)!
    }
    const started = state.thinkingStartedAt[messageId]
    if (type === 'thinking') {
      if (!started) state.thinkingStartedAt[messageId] = at
    } else if (started) {
      const thinking = item.blocks.find(candidate => candidate.type === 'thinking')
      if (thinking && !thinking.durationMs) thinking.durationMs = Math.max(0, at - started)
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
    const duration = existing?.blocks.find(block => block.type === 'thinking')?.durationMs
    const blocks: AssistantItem['blocks'] = []
    const toolUseIds: string[] = []
    for (const { block } of content) {
      if (block.case === 'toolUse') toolUseIds.push(block.value.id)
      if (block.case === 'text' && block.value.text) blocks.push({ type: 'text', text: block.value.text })
      if (block.case === 'thinking') blocks.push({ type: 'thinking', text: block.value.thinking, ...(duration ? { durationMs: duration } : {}) })
    }
    // Tool-only messages own calls even though they never need a visible row.
    for (const id of toolUseIds) state.toolOwners[id] = { messageId, count: toolUseIds.length }
    state.thinkingStartedAt[messageId] = 0
    if (!blocks.length) {
      if (existing) transcriptItems.remove(state, 'assistant', messageId)
      return
    }
    const snapshot: AssistantItem = { kind: 'assistant', id: messageId, model, blocks, streaming: false, toolUseIds }
    if (existing) Object.assign(existing, snapshot)
    else transcriptItems.append(state, snapshot)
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
