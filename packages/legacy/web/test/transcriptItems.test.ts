import { describe, expect, it } from 'vitest'
import { isReactive, reactive } from 'vue'
import { transcriptItems as rows } from '~/lib/session/transcript/items'
import type { SessionState, UserItem } from '~/lib/session/types'

function transcript(): Pick<SessionState, 'items' | 'index'> {
  return { items: [], index: {} }
}

function prompt(id: string, text = id): UserItem {
  return { kind: 'user', id, text, attachments: [] }
}

describe('transcript positions', () => {
  it('returns the reactive row and restores a shadowed key after removal', () => {
    const state = reactive(transcript())
    const first = rows.append(state, prompt('shared'))
    expect(isReactive(first)).toBe(true)
    rows.append(state, prompt('shared', 'repeat'))
    const task = rows.append(state, { kind: 'task', id: 'shared' })
    expect(rows.find(state, 'user', 'shared')?.text).toBe('repeat')
    rows.remove(state, 'user', 'shared')
    expect(rows.find(state, 'user', 'shared')).toBe(first)
    expect(rows.find(state, 'task', 'shared')).toBe(task)
  })

  it('rebuilds positions after cancelled deltas and removes the checkpoint inclusively', () => {
    const state = transcript()
    rows.append(state, prompt('before'))
    rows.append(state, { kind: 'assistant', id: 'partial', model: '', blocks: [], streaming: true, toolUseIds: [] })
    rows.append(state, prompt('checkpoint'))
    rows.append(state, prompt('after'))
    rows.dropStreaming(state)
    rows.rewind(state, 'missing')
    expect(state.items.map(item => item.id)).toEqual(['before', 'checkpoint', 'after'])
    rows.rewind(state, 'checkpoint')
    expect(state.items).toEqual([prompt('before')])
    expect(state.index).toEqual({ 'user:before': 0 })
  })
})
