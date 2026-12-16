import type { ToolItem, TranscriptItem } from '~/lib/session/types'
import { editedPath, fileChanges, isEditTool, netPatch, patchOf, patchStats, toolTarget, type FileChange, type PatchHunk } from '~/utils/tools'
import type { SessionFileDiff } from './sessionDiff'

/** One file's net changes and display metadata, in first-edit order for transcript replay. */
export interface DiffGroup {
  path: string
  label: string
  kind: FileChange['kind']
  oldPath: string
  hunks: PatchHunk[]
  stats: { add: number, del: number }
  binary: boolean
  tooLarge: boolean
}

/** Prepare changes for the file list and its clipboard actions. */
export const diff = {
  /**
   * @param path File path as reported by the client.
   * @param cwd Session working directory.
   * @returns A relative label for descendants, preserving paths outside the directory.
   */
  relative(path: string, cwd: string): string {
    const root = cwd.replace(/\/+$/, '')
    return root && path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path
  },

  /**
   * @param files Authoritative disk changes, including an explicitly empty list.
   * @param items Session transcript to replay before the first successful measurement.
   * @param cwd Session working directory.
   * @returns One group per changed file, omitting edits that cancel each other out.
   */
  groups(files: SessionFileDiff[] | undefined, items: TranscriptItem[], cwd: string): DiffGroup[] {
    if (files) {
      return files.map(file => ({
        path: file.path,
        label: file.label,
        kind: file.kind,
        oldPath: file.oldPath,
        hunks: file.hunks,
        stats: { add: file.add, del: file.del },
        binary: file.binary,
        tooLarge: file.tooLarge
      }))
    }
    const edits = items.filter((item): item is ToolItem => item.kind === 'tool' && isEditTool(item.name) && item.status === 'ok' && patchOf(item).length > 0)
    const kinds = new Map(fileChanges(edits).map(file => [file.path, file.kind]))
    const byPath = new Map<string, ToolItem[]>()
    for (const edit of edits) {
      const path = editedPath(edit)
      const group = byPath.get(path)
      if (group) group.push(edit)
      else byPath.set(path, [edit])
    }
    const groups: DiffGroup[] = []
    for (const [path, tools] of byPath) {
      const hunks = netPatch(tools) ?? tools.flatMap(patchOf)
      if (!hunks.length) continue
      groups.push({
        path,
        label: diff.relative(toolTarget(tools[0]!), cwd),
        kind: kinds.get(path) ?? 'M',
        oldPath: '',
        hunks,
        stats: patchStats(hunks),
        binary: false,
        tooLarge: false
      })
    }
    return groups
  },

  /**
   * @param hunks Full patch for one file.
   * @param limit Maximum number of lines currently requested.
   * @returns The visible prefix without modifying full hunks or their original coordinates.
   */
  visible(hunks: PatchHunk[], limit: number): PatchHunk[] {
    const result: PatchHunk[] = []
    for (const hunk of hunks) {
      if (limit <= 0) return result
      if (hunk.lines.length > limit) {
        result.push({ ...hunk, lines: hunk.lines.slice(0, limit) })
        return result
      }
      result.push(hunk)
      limit -= hunk.lines.length
    }
    return hunks
  },

  /**
   * @param label Display path of the selected file.
   * @param hunks All loaded hunks, including lines outside the visible prefix.
   * @returns The unified patch copied to the clipboard.
   */
  format(label: string, hunks: PatchHunk[]): string {
    const lines = [`--- a/${label}`, `+++ b/${label}`]
    for (const hunk of hunks) {
      lines.push(`@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@${hunk.header ? ' ' + hunk.header : ''}`)
      for (const line of hunk.lines) lines.push(line)
    }
    return lines.join('\n')
  }
}
