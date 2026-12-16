import { expect, it } from 'vitest'
import { diff } from '~/lib/files/diff'
import type { ToolItem } from '~/lib/session/types'
import type { PatchHunk } from '~/utils/tools'

const hunk: PatchHunk = { oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, header: 'title', lines: ['-before', '+after'] }

function write(path: string, content: string, originalFile?: string): ToolItem {
  return {
    kind: 'tool', id: path, name: 'Write', input: { file_path: path, content },
    summary: '', status: 'ok', output: '', result: { structuredPatch: [hunk], originalFile },
    resultSummary: '', durationMs: 0, startedAt: 0, messageId: 'm', grouped: false
  }
}

it('keeps disk results authoritative even for an empty diff or a rename with no hunks', () => {
  const edits = [write('/root/index', 'x')]
  expect(diff.groups([], edits, '/root')).toEqual([])
  const files = [{ path: '/root/b', label: 'b', kind: 'R' as const, oldPath: '/root/a', hunks: [], add: 0, del: 0, binary: true, tooLarge: false }]
  expect(diff.groups(files, edits, '/root')).toMatchObject([{ oldPath: '/root/a', label: 'b', kind: 'R', binary: true, stats: { add: 0, del: 0 } }])
})

it('groups successful edits in original order, and removes fully reverted files', () => {
  const groups = diff.groups(undefined, [
    write('/root/b', 'middle', 'first'),
    write('/root/a', 'modified', 'initial'),
    write('/roots/c', 'unknown'),
    write('/root/b', 'last', 'middle'),
    write('/root/a', 'initial', 'modified'),
    { ...write('/root/d', 'unfinished'), status: 'running' }
  ], '/root/')
  expect(groups.map(group => group.label)).toEqual(['b', '/roots/c'])
  expect(groups[0]!.stats).toEqual({ add: 1, del: 1 })
  expect(groups[0]!.hunks[0]!.lines).toEqual(['-first', '+last'])
  expect(groups[1]!.hunks).toEqual([hunk])
})

it('clips only the visible portion, retaining the full unified patch for copying', () => {
  const full = [hunk, { ...hunk, lines: ['-old', '+new'] }]
  const visible = diff.visible(full, 3)
  expect(visible[0]).toBe(hunk)
  expect(visible[1]!.lines).toEqual(['-old'])
  expect(diff.visible(full, 4)).toBe(full)
  expect(diff.format('file', full)).toBe('--- a/file\n+++ b/file\n@@ -1,1 +1,1 @@ title\n-before\n+after\n@@ -1,1 +1,1 @@ title\n-old\n+new')
})
