import type { LineAnchor } from '~/utils/diffAnchor'
import type { PatchHunk } from '~/utils/tools'

/** A numbered patch line. Context lines anchor comments on the new side. */
export interface PatchLine extends LineAnchor {
  kind: 'line'
  hunk: number
  oldLine?: number
  newLine?: number
  sign: '+' | '-' | ' '
}

type Row = PatchLine | { kind: 'hunk', first: boolean }

/**
 * @param hunks Visible patch hunks with original coordinates.
 * @returns Display rows and their stable comment coordinates in source order.
 */
export function resolvePatchRows(hunks: PatchHunk[]): Row[] {
  const rows: Row[] = []
  for (const [index, hunk] of hunks.entries()) {
    rows.push({ kind: 'hunk', first: index === 0 })
    let oldLine = hunk.oldStart
    let newLine = hunk.newStart
    for (const raw of hunk.lines) {
      const sign = raw[0] === '+' || raw[0] === '-' ? raw[0] : ' '
      rows.push({
        kind: 'line', hunk: index, sign, code: raw.slice(1),
        side: sign === '-' ? 'old' : 'new',
        line: sign === '-' ? oldLine : newLine,
        oldLine: sign === '+' ? undefined : oldLine++,
        newLine: sign === '-' ? undefined : newLine++
      })
    }
  }
  return rows
}

/**
 * @param rows Numbered rows from the unified view.
 * @returns Paired deletions and additions, padded at each context line or hunk boundary.
 */
export function resolveSplitRows(rows: Row[]) {
  const pairs: { cells: (PatchLine | undefined)[], separator: boolean }[] = []
  const removed: PatchLine[] = []
  const added: PatchLine[] = []
  let separator = false
  function append(left?: PatchLine, right?: PatchLine) {
    pairs.push({ cells: [left, right], separator })
    separator = false
  }
  function flush() {
    for (let i = 0; i < Math.max(removed.length, added.length); i++) append(removed[i], added[i])
    removed.length = 0
    added.length = 0
  }
  for (const row of rows) {
    if (row.kind === 'hunk') {
      flush()
      separator = !row.first
    } else if (row.sign === '-') removed.push(row)
    else if (row.sign === '+') added.push(row)
    else {
      flush()
      append(row, row)
    }
  }
  flush()
  return pairs
}
