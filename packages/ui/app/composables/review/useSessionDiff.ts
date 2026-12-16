import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { SessionState } from '~/lib/session/types'
import { diff, type DiffGroup } from '~/lib/files/diff'
import { SessionDiffLoader, type DiffBaseChoice, type SessionDiff } from '~/lib/files/sessionDiff'
import { useFilesStore } from '~/stores/files.store'
import { useConnectionStore } from '~/stores/connection.store'
import { useDiffFiles, type FileReview } from './useDiffFiles'

const TOOL_DEBOUNCE_MS = 500

/**
 * @param session Active session supplying the workspace and transcript fallback.
 * @returns The latest measurement, comparison controls and per-file review state.
 */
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
  const { resetLines, ...files } = useDiffFiles({ sid, live, review, groups })

  const finishedTools = computed<string>(() => session().items
    .filter(item => item.kind === 'tool' && item.status !== 'running')
    .map(item => item.id)
    .join(','))

  watch([sid, base, () => connection.version], () => {
    resetLines()
    restart()
  }, { flush: 'sync' })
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

  return { sid, live, base, refreshing, review, groups, totals, refresh, pickBase, ...files }
}
