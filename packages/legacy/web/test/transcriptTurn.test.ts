import { describe, expect, it } from 'vitest'
import { resolveTurn } from '~/lib/session/turn'
import type { AssistantItem, TurnItem, UserItem } from '~/lib/session/types'

const prompt: UserItem = { kind: 'user', id: 'u1', text: 'Check the port', attachments: [] }
const answer: AssistantItem = {
  kind: 'assistant', id: 'a1', model: 'm', streaming: false, toolUseIds: [],
  blocks: [{ type: 'thinking', text: 'private' }, { type: 'text', text: 'Checking.' }]
}
const footer: TurnItem = {
  kind: 'turn', id: 't1', model: 'm', result: 'success', durationMs: 1, costUsd: 0, errorMessage: '',
  usage: { inputTokens: 1, outputTokens: 2, cacheReadTokens: 0, cacheCreationTokens: 0 }
}

describe('transcript turn actions', () => {
  it('uses the nearest prompt, only assistant text blocks and the next prompt as fork boundary', () => {
    const turn = resolveTurn([
      { ...prompt, id: 'previous' }, { ...answer, id: 'old' }, { ...footer, id: 't0' },
      prompt, answer,
      { ...answer, id: 'a2', blocks: [{ type: 'text', text: 'Closed.' }, { type: 'text', text: 'Try again.' }] },
      footer, { ...prompt, id: 'next' }, { ...answer, id: 'after' }
    ], footer.id)
    expect(turn.prompt).toBe(prompt)
    expect(turn.answer).toBe('Checking.\n\nClosed.\n\nTry again.')
    expect(turn.forkBeforeId).toBe('next')
  })

  it('keeps an answer without a preceding prompt and forks the full conversation at the end', () => {
    const turn = resolveTurn([answer, footer], footer.id)
    expect(turn.prompt).toBeUndefined()
    expect(turn.answer).toBe('Checking.')
    expect(turn.forkBeforeId).toBeUndefined()
  })

  it('retains the preceding user message when the prompt only contains an attachment', () => {
    const upload: UserItem = {
      ...prompt, text: '',
      attachments: [{ kind: 'document', name: 'report.pdf', mediaType: 'application/pdf', size: 128 }]
    }
    const turn = resolveTurn([upload, footer], footer.id)
    expect(turn.prompt).toBe(upload)
    expect(turn.prompt?.text).toBe('')
    expect(turn.answer).toBe('')
  })
})
