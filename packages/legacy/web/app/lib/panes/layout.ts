import { PANE_REGISTRY, type PaneName } from '~/lib/panes/registry'

/** Row siblings sit side by side, column siblings stack vertically. */
export type SplitDir = 'row' | 'col'
/** Persisted panel tree for one session. */
export type LayoutNode = { kind: 'pane', pane: PaneName } | { kind: 'split', dir: SplitDir, children: LayoutNode[] }
/** Dropping at the center swaps panels. An edge inserts a sibling. */
export type DropRegion = 'left' | 'right' | 'top' | 'bottom' | 'center'

/** The moving pane and the drop preview shared by all visible hosts. */
export interface PaneDrag {
  src: PaneName
  target: PaneName | null
  region: DropRegion | null
}

const leaf = (pane: PaneName): LayoutNode => ({ kind: 'pane', pane })

/** List pane names in display order, including any nested splits. */
export function panesOf(n: LayoutNode | null): PaneName[] {
  if (!n) return []
  return n.kind === 'pane' ? [n.pane] : n.children.flatMap(panesOf)
}

/** Stable splitter panel ID for saving and restoring sizes. */
export const nodeKey = (n: LayoutNode): string => panesOf(n).join('+')

// Collapses one-child splits and merges a split into a parent of the same direction.
function simplify(n: LayoutNode | null): LayoutNode | null {
  if (!n || n.kind === 'pane') return n
  const children = n.children.map(simplify).filter((c): c is LayoutNode => !!c)
    .flatMap(c => c.kind === 'split' && c.dir === n.dir ? c.children : [c])
  if (children.length === 0) return null
  if (children.length === 1) return children[0]!
  return { kind: 'split', dir: n.dir, children }
}

function without(n: LayoutNode | null, pane: PaneName): LayoutNode | null {
  if (!n) return null
  if (n.kind === 'pane') return n.pane === pane ? null : n
  return simplify({ ...n, children: n.children.map(c => without(c, pane)).filter((c): c is LayoutNode => !!c) })
}

function mapLeaves(n: LayoutNode, f: (pane: PaneName) => LayoutNode): LayoutNode {
  return n.kind === 'pane' ? f(n.pane) : { ...n, children: n.children.map(c => mapLeaves(c, f)) }
}

/** The tree restricted to the open panes, with open panes missing from it appended to the outer row. */
export function reconcile(tree: LayoutNode | null, open: PaneName[]): LayoutNode | null {
  let t = tree
  for (const p of panesOf(tree)) {
    if (!open.includes(p)) t = without(t, p)
  }
  const seen = new Set(panesOf(t))
  for (const p of open) {
    if (seen.has(p)) continue
    t = !t ? leaf(p) : t.kind === 'split' && t.dir === 'row' ? { ...t, children: [...t.children, leaf(p)] } : { kind: 'split', dir: 'row', children: [t, leaf(p)] }
  }
  return simplify(t)
}

// Narrowest a pane can usefully be; the layout adapts to the pane area's width with these.
const DEFAULT_MIN = 320
const minOf = (p: PaneName) => PANE_REGISTRY[p].minWidth ?? DEFAULT_MIN

/** Width a node needs: side by side the minimums add up, stacked the widest one counts. */
export function minWidth(n: LayoutNode | null): number {
  if (!n) return 0
  if (n.kind === 'pane') return minOf(n.pane)
  const ws = n.children.map(minWidth)
  return n.dir === 'row' ? ws.reduce((a, b) => a + b, 0) : Math.max(...ws)
}

/**
 * Adds a newly opened pane: a new column when the pane area has room for it (details stays the first
 * column, next to the transcript), otherwise stacked under the last content column. width 0 (not measured yet) means room.
 */
export function placeNew(tree: LayoutNode | null, pane: PaneName, width: number): LayoutNode {
  if (!tree) return leaf(pane)
  const cols = tree.kind === 'split' && tree.dir === 'row' ? tree.children : [tree]
  const isDetails = (c: LayoutNode) => c.kind === 'pane' && c.pane === 'details'
  if (pane === 'details') return simplify({ kind: 'split', dir: 'row', children: [leaf(pane), ...cols] })!
  const fits = !width || minWidth(tree) + minOf(pane) <= width
  const content = cols.filter(c => !isDetails(c))
  const last = content[content.length - 1]
  if (fits || !last) {
    return simplify({ kind: 'split', dir: 'row', children: [...cols, leaf(pane)] })!
  }
  const stacked: LayoutNode = last.kind === 'split' && last.dir === 'col'
    ? { ...last, children: [...last.children, leaf(pane)] }
    : { kind: 'split', dir: 'col', children: [last, leaf(pane)] }
  return simplify({ kind: 'split', dir: 'row', children: cols.map(c => c === last ? stacked : c) })!
}

/** The tree as shown in `width`: details steps aside when the panes would not fit with it. */
export function fitToWidth(tree: LayoutNode | null, width: number): LayoutNode | null {
  if (!tree || !width || minWidth(tree) <= width) return tree
  const ps = panesOf(tree)
  if (!ps.includes('details') || ps.length < 2) return tree
  return reconcile(tree, ps.filter(p => p !== 'details'))
}

/** Moves pane `src` next to (or in place of) pane `target`. */
export function movePane(tree: LayoutNode | null, src: PaneName, target: PaneName, region: DropRegion): LayoutNode | null {
  if (!tree || src === target) return tree
  const open = panesOf(tree)
  if (!open.includes(src) || !open.includes(target)) return tree
  if (region === 'center') return mapLeaves(tree, p => leaf(p === src ? target : p === target ? src : p))
  const dir: SplitDir = region === 'left' || region === 'right' ? 'row' : 'col'
  const before = region === 'left' || region === 'top'
  const insert = (n: LayoutNode): LayoutNode => {
    if (n.kind === 'pane') {
      return n.pane === target ? { kind: 'split', dir, children: before ? [leaf(src), n] : [n, leaf(src)] } : n
    }
    // Same direction as the parent: become a sibling instead of nesting a new split.
    const i = n.children.findIndex(c => c.kind === 'pane' && c.pane === target)
    if (i >= 0 && n.dir === dir) {
      const children = [...n.children]
      children.splice(before ? i : i + 1, 0, leaf(src))
      return { ...n, children }
    }
    return { ...n, children: n.children.map(insert) }
  }
  return simplify(insert(without(tree, src)!))
}

/** The drop region of a point inside a pane's rect: the nearest edge within 30%, else its middle. */
export function regionAt(r: DOMRect, x: number, y: number): DropRegion {
  const fx = (x - r.left) / r.width
  const fy = (y - r.top) / r.height
  const edges: [DropRegion, number][] = [['left', fx], ['right', 1 - fx], ['top', fy], ['bottom', 1 - fy]]
  const [nearest, dist] = edges.reduce((a, b) => b[1] < a[1] ? b : a)
  return dist < 0.3 ? nearest : 'center'
}

/** Resolve the preferred width of a column from its widest panel. */
function columnWidth(node: LayoutNode): number {
  return Math.max(...panesOf(node).map(pane => PANE_REGISTRY[pane].width))
}

/** Sum the initial column widths before the splitter applies viewport constraints. */
export function layoutWidth(node: LayoutNode): number {
  if (node.kind === 'pane' || node.dir === 'col') return columnWidth(node)
  return node.children.reduce((width, child) => width + columnWidth(child), 0)
}

/** Resolve the initial percentage of a child within its parent split. */
export function splitShare(parent: LayoutNode, child: LayoutNode): number {
  if (parent.kind === 'pane') return 100
  if (parent.dir === 'col') return 100 / parent.children.length
  return columnWidth(child) / layoutWidth(parent) * 100
}
