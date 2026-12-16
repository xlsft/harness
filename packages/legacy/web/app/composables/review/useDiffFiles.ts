import { computed, ref, shallowReactive, watch, type ComputedRef } from 'vue'
import { diff, type DiffGroup } from '~/lib/files/diff'
import type { DiffBaseChoice, SessionDiff } from '~/lib/files/sessionDiff'
import { useConnectionStore } from '~/stores/connection.store'
import { useFilesStore } from '~/stores/files.store'
import type { PatchHunk } from '~/utils/tools'

/** Comparison and file disclosure choices retained for one session. */
export interface FileReview {
  base: DiffBaseChoice
  collapsed: Record<string, boolean>
  viewed: Record<string, boolean>
}

const LINES_STEP = 1000
const DOCUMENT = /\.(docx|docm|dotx|dotm|xlsx|xlsm|xltx|xltm|pptx|pptm|potx|potm|ppsx|ppsm|pdf)$/i

/**
 * @param source Current session, measured changes, grouped files and per-session review flags.
 * @returns Virtual rows, lazy file reads and file-level disclosure, pagination and review actions.
 */
export function useDiffFiles(source: {
  sid: ComputedRef<string>
  live: ComputedRef<SessionDiff | undefined>
  review: ComputedRef<FileReview>
  groups: ComputedRef<DiffGroup[]>
}) {
  const { sid, live, review, groups } = source
  const workspace = useFilesStore()
  const connection = useConnectionStore()
  const shownLines = ref<Record<string, number>>({})

  function setCollapsed(path: string, collapsed: boolean) {
    review.value.collapsed[path] = collapsed
  }

  function toggleViewed(path: string) {
    const value = !review.value.viewed[path]
    review.value.viewed[path] = value
    setCollapsed(path, value)
  }

  const isCollapsed = (path: string) => review.value.collapsed[path] ?? !!live.value?.large

  // A pending file belongs to one snapshot. Late completions can only update the old map.
  const snapshot = computed(() => ({
    id: sid.value,
    connection: connection.version,
    base: review.value.base,
    version: live.value?.version,
    hunks: shallowReactive(new Map<string, PatchHunk[] | undefined>())
  }))
  const openFiles = computed<string[]>(() => live.value?.large
    ? groups.value.filter(g => !isCollapsed(g.path) && !g.binary && !g.tooLarge).map(g => g.path)
    : [])

  function hunksOf(group: DiffGroup): PatchHunk[] {
    return live.value?.large ? snapshot.value.hunks.get(group.path) ?? [] : group.hunks
  }

  function noHunks(group: DiffGroup) {
    if (group.binary) return DOCUMENT.test(group.path) ? 'Document that cannot be compared by content' : 'Binary file'
    if (group.tooLarge) return 'Too large to show'
    if (live.value?.large && !snapshot.value.hunks.get(group.path)) return 'Loading…'
    if (hunksOf(group).length) return ''
    if (DOCUMENT.test(group.path)) return 'The file changed, its readable content did not'
    return group.kind === 'R' ? 'Renamed, no line changes' : 'No line changes'
  }

  const limit = (path: string) => shownLines.value[path] ?? LINES_STEP
  const visibleLines = (group: DiffGroup) => diff.visible(hunksOf(group), limit(group.path))
  function hiddenLines(group: DiffGroup) {
    const total = hunksOf(group).reduce((count, hunk) => count + hunk.lines.length, 0)
    return Math.max(0, total - limit(group.path))
  }

  function resetLines() {
    shownLines.value = {}
  }

  function showMore(path: string) {
    shownLines.value[path] = limit(path) + LINES_STEP
  }

  function createFileRow(group: DiffGroup) {
    // Keep the full patch for clipboard actions. Only rendered rows need a clipped patch.
    const file = computed(() => {
      const collapsed = isCollapsed(group.path)
      const message = collapsed ? '' : noHunks(group)
      const expanded = !collapsed && !message
      const hidden = expanded ? hiddenLines(group) : 0
      return {
        collapsed, message, hidden, next: Math.min(hidden, LINES_STEP),
        hunks: hunksOf(group), visible: expanded ? visibleLines(group) : []
      }
    })
    return {
      kind: 'file' as const,
      group,
      get file() {
        return file.value
      }
    }
  }

  type DiffRow = { kind: 'summary' } | { kind: 'truncated' } | ReturnType<typeof createFileRow>
  const rows = computed<DiffRow[]>(() => [
    { kind: 'summary' },
    ...(live.value?.truncated ? [{ kind: 'truncated' as const }] : []),
    ...groups.value.map(createFileRow)
  ])

  watch([snapshot, openFiles], async ([current, paths], _, onCleanup) => {
    if (!current.connection) return
    let active = true
    onCleanup(() => {
      active = false
    })
    for (const path of paths) {
      if (!active) break
      if (current.hunks.has(path)) continue
      current.hunks.set(path, undefined)
      try {
        const file = await workspace.sessionFileDiff(current.id, path, current.base)
        current.hunks.set(path, file.hunks)
      } catch {
        current.hunks.set(path, [])
      }
    }
  }, { immediate: true })

  return {
    rows, step: LINES_STEP, resetLines, setCollapsed, toggleViewed, isCollapsed,
    hunksOf, noHunks, visibleLines, hiddenLines, showMore
  }
}
