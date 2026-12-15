import { computed, onBeforeUnmount, onMounted, ref, shallowReactive, watch } from 'vue'
import type { SessionState } from '~/lib/session/types'
import { diff, type DiffGroup } from '~/lib/files/diff'
import { SessionDiffLoader, type DiffBaseChoice, type SessionDiff } from '~/lib/files/sessionDiff'
import { useFilesStore } from '~/stores/files.store'
import { useConnectionStore } from '~/stores/connection.store'
import type { PatchHunk } from '~/utils/tools'

interface FileReview {
  base: DiffBaseChoice
  collapsed: Record<string, boolean>
  viewed: Record<string, boolean>
}

type DiffRow = { kind: 'summary' } | { kind: 'truncated' } | { kind: 'file', group: DiffGroup }
const TOOL_DEBOUNCE_MS = 500
const LINES_STEP = 1000
const DOCUMENT = /\.(docx|docm|dotx|dotm|xlsx|xlsm|xltx|xltm|pptx|pptm|potx|potm|ppsx|ppsm|pdf)$/i

/** Keeps measured changes and review flags per session. Falls back to transcript edits until the client answers. */
export function useSessionDiff(session: () => SessionState) {
  const workspace = useFilesStore()
  const connection = useConnectionStore()
  const measured = useState<Record<string, SessionDiff>>('diff-measured', () => ({}))
  const reviews = useState<Record<string, FileReview>>('diff-reviews', () => ({}))
  const sid = computed<string>(() => session().meta.id)
  watch(sid, (id) => {
    reviews.value[id] ??= { base: { kind: 'all' }, collapsed: {}, viewed: {} }
  }, { immediate: true, flush: 'sync' })

  const review = computed<FileReview>(() => reviews.value[sid.value]!)
  const live = computed<SessionDiff | undefined>(() => measured.value[sid.value])
  const base = computed<DiffBaseChoice>(() => review.value.base)
  const refreshing = ref<boolean>(false)
  const shownLines = ref<Record<string, number>>({})
  let toolTimer: ReturnType<typeof setTimeout> | undefined
  let mounted = false
  let refreshId = 0

  const loader = new SessionDiffLoader({
    base: base.value,
    shouldPoll: () => document.visibilityState === 'visible',
    fetch: (version, choice) => workspace.diff(sid.value, version, choice),
    onChange: (result) => {
      measured.value[sid.value] = result
    },
    onError: () => {
      // Keep the previous measurement, or the transcript fallback.
    }
  })

  async function refresh() {
    const request = ++refreshId
    refreshing.value = true
    await loader.load()
    if (request === refreshId) refreshing.value = false
  }

  function restart() {
    clearTimeout(toolTimer)
    loader.setBase(base.value)
    loader.reset(live.value?.version)
    if (mounted) void refresh()
  }

  function pickBase(choice: DiffBaseChoice) {
    const { [sid.value]: _previous, ...others } = measured.value
    measured.value = others
    review.value.base = choice
  }

  function toggleViewed(path: string) {
    const value = !review.value.viewed[path]
    review.value.viewed[path] = value
    review.value.collapsed[path] = value
  }

  const isCollapsed = (path: string) => review.value.collapsed[path] ?? !!live.value?.large
  const groups = computed<DiffGroup[]>(() => diff.groups(live.value?.files, session().items, session().meta.cwd))
  const totals = computed(() => {
    let add = 0
    let del = 0
    for (const { stats } of groups.value) {
      add += stats.add
      del += stats.del
    }
    return { add, del }
  })
  const rows = computed<DiffRow[]>(() => [
    { kind: 'summary' },
    ...(live.value?.truncated ? [{ kind: 'truncated' as const }] : []),
    ...groups.value.map(group => ({ kind: 'file' as const, group }))
  ])

  // A pending file belongs to one snapshot. Late completions can only update the old map.
  const snapshot = computed(() => ({
    id: sid.value,
    connection: connection.version,
    base: base.value,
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

  function showMore(path: string) {
    shownLines.value[path] = limit(path) + LINES_STEP
  }

  const finishedTools = computed<string>(() => session().items
    .filter(item => item.kind === 'tool' && item.status !== 'running')
    .map(item => item.id)
    .join(','))

  watch([sid, base, () => connection.version], () => {
    shownLines.value = {}
    restart()
  }, { flush: 'sync' })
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
        const file = await workspace.fileDiff(current.id, path, current.base)
        current.hunks.set(path, file.hunks)
      } catch {
        current.hunks.set(path, [])
      }
    }
  }, { immediate: true })
  watch([sid, finishedTools], ([id], [before]) => {
    if (id !== before) return
    clearTimeout(toolTimer)
    toolTimer = setTimeout(() => void refresh(), TOOL_DEBOUNCE_MS)
  })
  watch([sid, () => session().meta.status], ([id, status], [previous, before]) => {
    if (id === previous && before === 'working' && status !== 'working') void refresh()
  })
  onMounted(() => {
    mounted = true
    restart()
    loader.start()
  })
  onBeforeUnmount(() => {
    mounted = false
    clearTimeout(toolTimer)
    loader.stop()
    loader.reset()
  })

  return {
    sid, live, base, refreshing, review, groups, totals, rows, step: LINES_STEP,
    refresh, pickBase, toggleViewed, isCollapsed, hunksOf, noHunks, visibleLines, hiddenLines, showMore
  }
}
