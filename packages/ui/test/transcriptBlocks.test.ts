import { describe, expect, it } from 'vitest'
import { buildTranscript } from '~/lib/session/transcript'
import type { ComputerAccessItem, TodosItem, ToolItem } from '~/lib/session/types'

function tool(id: string, name: string): ToolItem {
  return {
    kind: 'tool', id, name, input: { id: 'preview' }, summary: '', status: 'ok', output: '',
    result: null, resultSummary: '', durationMs: 5, startedAt: 1, messageId: id, grouped: false
  }
}

describe('transcript blocks', () => {
  it('groups successful visuals at the latest revision while keeping failed calls visible', () => {
    const first = tool('first', 'Visual')
    const last = tool('last', 'Visual')
    const failed = tool('failed', 'Visual')
    failed.status = 'error'
    const { blocks } = buildTranscript([first, failed, last])
    expect(blocks).toMatchObject([
      { kind: 'cluster', entries: [{ kind: 'tool', tool: failed }] },
      { kind: 'visual', versions: [first, last] }
    ])
  })

  it('hides only the call replaced by its own access card', () => {
    const access: ComputerAccessItem = {
      kind: 'computerAccess', id: 'card', toolUseId: 'matched', reason: '', profileName: '',
      apps: [], missing: [], state: 'pending', approved: []
    }
    const other = tool('other', 'ComputerAccess')
    const { blocks } = buildTranscript([tool('matched', 'ComputerAccess'), other, access])
    expect(blocks).toMatchObject([
      { kind: 'cluster', entries: [{ tool: other }] },
      { kind: 'item', item: access }
    ])
  })

  it('pins only the current plan and returns it to history when completed', () => {
    const plan: TodosItem = {
      kind: 'todos', id: 'plan',
      todos: [{ content: 'test', activeForm: 'testing', status: 'in_progress', agentIds: [], taskIds: [] }]
    }
    expect(buildTranscript([plan])).toEqual({ blocks: [], pinnedPlan: plan })
    const done: TodosItem = { ...plan, id: 'done', todos: plan.todos.map(t => ({ ...t, status: 'completed' })) }
    expect(buildTranscript([plan, done])).toMatchObject({ blocks: [{ item: plan }, { item: done }], pinnedPlan: undefined })
  })
})
