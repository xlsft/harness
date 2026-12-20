import type { TranscriptView } from '~/stores/styles.store'
import type { TodosItem, ToolItem, TranscriptItem } from './types'
import { SESSION_CARD_TOOLS } from './links'
import { findingsOf, sentFilesOf } from './userTools'

/** A tool call or interleaved model note rendered within one cluster. */
export type ClusterEntry
  = | { kind: 'tool', key: string, tool: ToolItem }
    | { kind: 'note', key: string, text: string, thinking: boolean }

// Tool calls whose own card replaces them.
const HIDDEN_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode', 'TodoWrite', 'WrapUp'])

/** One independently keyed row in the virtualized transcript. */
export type Block
  = | { kind: 'item', key: string, item: TranscriptItem }
    | { kind: 'group', key: string, tools: ToolItem[] }
    | { kind: 'visual', key: string, versions: ToolItem[] }
    | { kind: 'cluster', key: string, entries: ClusterEntry[] }
    | { kind: 'files', key: string, tool: ToolItem }
    | { kind: 'findings', key: string, tool: ToolItem }
    // Answer text between tool calls: always a full block, never a cluster note.
    | { kind: 'text', key: string, messageId: string, text: string, streaming: boolean }

// Visual calls by id: one card per id, at its latest call, with the earlier calls as versions.
const isVisual = (i: TranscriptItem) => i.kind === 'tool' && i.name === 'Visual' && i.status !== 'error'
function visualVersions(items: readonly TranscriptItem[]) {
  const by = new Map<string, ToolItem[]>()
  for (const item of items) {
    if (item.kind !== 'tool' || !isVisual(item)) continue
    const id = String(item.input.id ?? item.id)
    const versions = by.get(id)
    if (versions) versions.push(item)
    else by.set(id, [item])
  }
  return by
}

// Tools that stay on their own: agents have their own card, entering plan mode is a notice.
const UNCLUSTERED = new Set(['Task', 'Agent', 'EnterPlanMode', ...SESSION_CARD_TOOLS])
const clusterable = (b: Block) => b.kind === 'group' || (b.kind === 'item' && ((b.item.kind === 'tool' && !UNCLUSTERED.has(b.item.name)) || b.item.kind === 'assistant'))
const isToolBlock = (b: Block) => b.kind === 'group' || (b.kind === 'item' && b.item.kind === 'tool')
function clusterEntries(run: Block[]): ClusterEntry[] {
  return run.flatMap((b): ClusterEntry[] => {
    if (b.kind === 'group') return b.tools.map(t => ({ kind: 'tool', key: t.id, tool: t }))
    if (b.kind !== 'item') return []
    if (b.item.kind === 'tool') return [{ kind: 'tool', key: b.item.id, tool: b.item }]
    if (b.item.kind !== 'assistant') return []
    const id = b.item.id
    return b.item.blocks.flatMap((blk, i): ClusterEntry[] => blk.text.trim() ? [{ kind: 'note', key: `${id}:${i}`, text: blk.text, thinking: blk.type === 'thinking' }] : [])
  })
}
// Runs of tool calls (with what the model thought between them) fold into one cluster from the first call, so the
// layout does not jump when the next one comes; what the model says after the last call stays out, it is the answer.
// Answer text never folds: an assistant item between calls splits around its text blocks, which stay full-width;
// only the thinking joins the cluster as notes.
function splitAssistant(b: Block & { kind: 'item' }): Block[] {
  const item = b.item
  if (item.kind !== 'assistant') return [b]
  const parts: Block[] = []
  let thoughts: typeof item.blocks = []
  const last = item.blocks.length - 1
  const flushThoughts = (at: number) => {
    if (!thoughts.length) return
    parts.push({ kind: 'item', key: `${b.key}:th${at}`, item: { ...item, id: `${item.id}:th${at}`, blocks: thoughts } })
    thoughts = []
  }
  item.blocks.forEach((blk, i) => {
    if (blk.type === 'thinking') {
      thoughts.push(blk)
      return
    }
    flushThoughts(i)
    parts.push({ kind: 'text', key: `${b.key}:tx${i}`, messageId: item.id, text: blk.text, streaming: !!item.streaming && i === last })
  })
  flushThoughts(item.blocks.length)
  return parts
}
function clustered(blocks: Block[]): Block[] {
  const out: Block[] = []
  let run: Block[] = []
  const flush = () => {
    let end = run.length
    while (end > 0 && !isToolBlock(run[end - 1]!)) end--
    let start = 0
    while (start < end && !isToolBlock(run[start]!)) start++
    const core = run.slice(start, end)
    const entries = clusterEntries(core)
    if (entries.some(e => e.kind === 'tool')) {
      out.push(...run.slice(0, start), { kind: 'cluster', key: 'c:' + core[0]!.key, entries }, ...run.slice(end))
    } else out.push(...run)
    run = []
  }
  for (const b of blocks) {
    if (clusterable(b)) {
      if (b.kind === 'item' && b.item.kind === 'assistant' && b.item.blocks.some(x => x.type !== 'thinking' && x.text.trim())) {
        for (const part of splitAssistant(b)) {
          if (part.kind === 'text') {
            flush()
            out.push(part)
          } else run.push(part)
        }
        continue
      }
      run.push(b)
    } else {
      flush()
      out.push(b)
    }
  }
  flush()
  return out
}

// The most recent unfinished plan stays below the messages until it is done.
function pinnedPlanOf(items: readonly TranscriptItem[]): TodosItem | undefined {
  const item = items.findLast(i => i.kind === 'todos')
  return item?.todos.some(t => t.status !== 'completed') ? item : undefined
}

/**
 * @param items Session events in display order.
 * @param view Detail level, preserving interactive requests and delivered artifacts.
 * @returns Visible transcript rows and the active plan.
 */
export function buildTranscript(items: readonly TranscriptItem[], view: TranscriptView = 'normal'): { blocks: Block[], pinnedPlan?: TodosItem } {
  const pinnedPlan = pinnedPlanOf(items)
  // Each report supersedes all previous findings.
  const latestFindings = items.findLast(i => i.kind === 'tool' && !!findingsOf(i))
  const visuals = visualVersions(items)
  const accessCards = new Set<string>()
  const skillCards = new Set<string>()
  for (const item of items) {
    if (item.kind === 'computerAccess') accessCards.add(item.toolUseId)
    if (item.kind === 'demoSkillReview') skillCards.add(item.toolUseId)
  }
  const out: Block[] = []
  for (const item of items) {
    if (item === pinnedPlan) continue
    if (item.kind === 'tool' && sentFilesOf(item)) {
      out.push({ kind: 'files', key: 'f:' + item.id, tool: item })
      continue
    }
    if (item.kind === 'tool' && findingsOf(item)) {
      if (item === latestFindings) out.push({ kind: 'findings', key: 'r:' + item.id, tool: item })
      continue
    }
    if (item.kind === 'tool' && isVisual(item)) {
      const versions = visuals.get(String(item.input.id ?? item.id))!
      if (versions[versions.length - 1] === item) out.push({ kind: 'visual', key: 'v:' + String(item.input.id ?? item.id), versions })
      continue
    }
    if (item.kind === 'tool') {
      if (HIDDEN_TOOLS.has(item.name)) continue
      // The access card replaces the call; after a client restart there is no card, and the row stays.
      if (item.name === 'ComputerAccess' && accessCards.has(item.id)) continue
      if (item.name === 'DemoSkillSave' && skillCards.has(item.id)) continue
      if (view === 'focus' && !UNCLUSTERED.has(item.name) && item.status === 'ok') continue
      if (view !== 'verbose' && item.grouped && !SESSION_CARD_TOOLS.has(item.name)) {
        const last = out[out.length - 1]
        if (last?.kind === 'group' && last.tools[0]?.messageId === item.messageId) {
          last.tools.push(item)
          continue
        }
        out.push({ kind: 'group', key: 'g:' + item.id, tools: [item] })
        continue
      }
    }
    if (view === 'focus' && item.kind === 'assistant') {
      out.push(...splitAssistant({ kind: 'item', key: 'assistant:' + item.id, item }).filter(part => part.kind === 'text'))
      continue
    }
    out.push({ kind: 'item', key: item.kind + ':' + item.id, item })
  }
  return { blocks: view === 'normal' || view === 'focus' ? clustered(out) : out, pinnedPlan }
}
