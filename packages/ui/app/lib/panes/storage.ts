import type { LayoutNode } from './layout'
import { isPane, PANE_REGISTRY, type PaneName } from './registry'

const PANE_SELECTION_KEY = 'harness-panes'
const PANE_LAYOUT_KEY = 'harness-pane-layouts'
// Every valid split has at least two children and every pane occurs at most once.
const PANE_MAX_DEPTH = Object.keys(PANE_REGISTRY).length

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readSessions(key: string): Record<string, unknown> | undefined {
  if (typeof window === 'undefined') return
  let raw: string | null
  try {
    raw = localStorage.getItem(key)
  } catch {
    // A blocked read must not cause the next write to replace every session.
    return
  }
  if (!raw) return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    return isRecord(parsed) ? parsed : {}
  } catch {
    // An invalid document has no recoverable session map.
    return {}
  }
}

function loadSessions<T>(key: string, resolve: (value: unknown) => T | undefined): Record<string, T> {
  const sessions: Record<string, T> = Object.create(null)
  for (const [id, raw] of Object.entries(readSessions(key) ?? {})) {
    const value = resolve(raw)
    if (value !== undefined) sessions[id] = value
  }
  return sessions
}

function saveSession(key: string, id: string, value: PaneName[] | LayoutNode | null) {
  // Another tab may have changed a different session since this workspace opened.
  const sessions = readSessions(key)
  if (!sessions) return
  if (value === null) Reflect.deleteProperty(sessions, id)
  const next = value === null ? sessions : { ...sessions, [id]: value }
  try {
    localStorage.setItem(key, JSON.stringify(next))
  } catch {
    // The live workspace still works when persistent storage is unavailable or full.
  }
}

function resolveSelection(values: readonly unknown[]): PaneName[] {
  const panes = new Set<PaneName>()
  for (const value of values) {
    if (typeof value === 'string' && isPane(value)) panes.add(value)
  }
  return panes.delete('details') ? ['details', ...panes] : [...panes]
}

function resolveLayout(value: unknown, seen = new Set<PaneName>(), depth = 0): LayoutNode | undefined {
  if (!isRecord(value) || depth >= PANE_MAX_DEPTH) return
  const { kind, pane, dir, children } = value
  if (kind === 'pane') {
    if (typeof pane !== 'string' || !isPane(pane) || seen.has(pane)) return
    seen.add(pane)
    return { kind, pane }
  }
  if (kind !== 'split' || (dir !== 'row' && dir !== 'col') || !Array.isArray(children)) return
  const nodes: LayoutNode[] = []
  for (const child of children) {
    const node = resolveLayout(child, seen, depth + 1)
    if (node) nodes.push(node)
  }
  if (nodes.length < 2) return nodes[0]
  return { kind, dir, children: nodes }
}

/**
 * Restore open panes independently for each session.
 * @returns Selections with details first, including explicit empty selections.
 */
export function loadPaneSelections(): Record<string, PaneName[]> {
  return loadSessions(PANE_SELECTION_KEY, value => Array.isArray(value) ? resolveSelection(value) : undefined)
}

/**
 * Remember a selection from a workspace action or link.
 * @param id Session that owns the selection.
 * @param names Requested pane names in opening order.
 * @returns The normalized selection to use even if storage is unavailable.
 */
export function savePaneSelection(id: string, names: readonly string[]): PaneName[] {
  const panes = resolveSelection(names)
  saveSession(PANE_SELECTION_KEY, id, panes)
  return panes
}

/**
 * Recover valid branches of each persisted layout.
 * @returns Session layouts without duplicate or unregistered panes.
 */
export function loadPaneLayouts(): Record<string, LayoutNode> {
  return loadSessions(PANE_LAYOUT_KEY, resolveLayout)
}

/**
 * Update one session without replacing other sessions' arrangements.
 * @param id Session that owns the layout.
 * @param layout Current pane tree, or null to remove it.
 */
export function savePaneLayout(id: string, layout: LayoutNode | null): void {
  saveSession(PANE_LAYOUT_KEY, id, resolveLayout(layout) ?? null)
}
