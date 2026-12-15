import type { SessionState, TranscriptItem } from '../types'

type Transcript = Pick<SessionState, 'items' | 'index'>
type Kind = TranscriptItem['kind']

function key(kind: Kind, id: string) {
  return kind + ':' + id
}

function reindex(state: Transcript) {
  const index: Transcript['index'] = {}
  state.items.forEach((item, position) => {
    index[key(item.kind, item.id)] = position
  })
  state.index = index
}

/** Keep ordered transcript rows and their latest positions consistent across live events and replay. */
export const transcriptItems = {
  /** Return the last matching row. Different kinds may share an event identifier. */
  find<K extends Kind>(state: Transcript, kind: K, id: string) {
    const position = state.index[key(kind, id)]
    return position === undefined ? undefined : state.items[position] as Extract<TranscriptItem, { kind: K }>
  },

  /** Append a row and return the stored instance so Vue observes subsequent edits. */
  append<T extends TranscriptItem>(state: Transcript, item: T): T {
    const position = state.items.length
    state.index[key(item.kind, item.id)] = position
    state.items.push(item)
    return state.items[position] as T
  },

  /** Keep the original row and its position when a run publishes a fresh snapshot. */
  upsertRun(state: Transcript, snapshot: Extract<TranscriptItem, { kind: 'hook' | 'worktreeSetup' }>) {
    const row = transcriptItems.find(state, snapshot.kind, snapshot.id)
    if (row) Object.assign(row, snapshot)
    else transcriptItems.append(state, snapshot)
  },

  /** Remove the latest match and restore any previous match for the same key. */
  remove(state: Transcript, kind: Kind, id: string) {
    const position = state.index[key(kind, id)]
    if (position === undefined) return
    state.items.splice(position, 1)
    reindex(state)
  },

  /** Return the discarded prompt and suffix, or no rows for an unknown checkpoint. */
  rewind(state: Transcript, checkpointId: string) {
    const position = state.index[key('user', checkpointId)]
    if (position === undefined) return []
    const removed = state.items.splice(position)
    reindex(state)
    return removed
  },

  /** Discard streaming replies left without a final message after cancellation. */
  dropStreaming(state: Transcript) {
    const kept = state.items.filter(item => !(item.kind === 'assistant' && item.streaming))
    if (kept.length === state.items.length) return
    state.items = kept
    reindex(state)
  }
}
