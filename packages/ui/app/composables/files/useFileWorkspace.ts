import { errorText } from '~/lib/error'
import { createSharedRead } from '~/lib/sharedRead'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useConnectionStore } from '~/stores/connection.store'
import { useFilesStore } from '~/stores/files.store'
import type { SessionState, ToolItem } from '~/lib/session/types'
import type { FileEntry, FileRoot, GitStatus } from '~/lib/files/types'
import { ancestorsToExpand, buildRows, isWithin, writtenPaths, type TreeRow } from '~/lib/files/tree'
import { useFileTabs, type FileTabState } from './useFileTabs'
import { useFileReads } from './useFileReads'
import { useFileFilter } from './useFileFilter'

const FILES_REFRESH = 8000
const FILES_SETTINGS_KEY = 'harness-files-settings'
interface Settings { tree: boolean, wrap: boolean, showIgnored: boolean, tabSize: number }
function loadSettings(): Settings {
  const defaults: Settings = { tree: true, wrap: false, showIgnored: false, tabSize: 4 }
  if (!import.meta.client) return defaults
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(FILES_SETTINGS_KEY) ?? '{}') }
  } catch {
    return defaults
  }
}
interface ViewState extends FileTabState {
  cwd: string
  expanded: string[]
}
function omit<T>(entries: Record<string, T>, path: string) {
  const { [path]: _removed, ...remaining } = entries
  return remaining
}

/**
 * Binds one mounted file tree and its preview cache to the selected session.
 * @param session Current pane session, including remote status and completed writes.
 * @returns Session tabs, tree rows, filter and file operations for this pane.
 */
export function useFileWorkspace(session: () => SessionState) {
  const workspace = useFilesStore()
  const connection = useConnectionStore()
  const sid = computed<string>(() => session().meta.id)
  const cwd = computed<string>(() => session().meta.cwd)
  const remote = computed<boolean>(() => !!session().meta.remote)
  const settings = useState<Settings>('files-settings', loadSettings)
  watch(settings, (s) => {
    try {
      localStorage.setItem(FILES_SETTINGS_KEY, JSON.stringify(s))
    } catch {
      // Storage unavailable: settings last for this page only.
    }
  }, { deep: true })

  const views = useState<Record<string, ViewState>>('files-views', () => ({}))
  watch(sid, (id) => {
    if (!views.value[id]) views.value[id] = { cwd: cwd.value, tabs: [], selected: '', expanded: [], source: {} }
  }, { immediate: true, flush: 'sync' })
  const vs = computed<ViewState>(() => views.value[sid.value]!)

  const roots = ref<FileRoot[]>([])
  const rootsError = ref<string>()
  const listings = ref<Record<string, FileEntry[]>>({})
  const status = ref<Record<string, GitStatus>>({})
  const reader = () => connection.version && !remote.value ? sid.value : undefined
  const tabs = useFileTabs(vs, reader)
  const rows = computed<TreeRow[]>(() => buildRows({ roots: roots.value, listings: listings.value, expanded: new Set(vs.value.expanded), status: status.value }))
  let revision = 0

  const directories = useFileReads(reader, async (id, dir, current) => {
    try {
      const result = await workspace.list(id, dir, { showIgnored: settings.value.showIgnored })
      if (current()) listings.value = { ...listings.value, [dir]: result.entries }
    } catch (error) {
      if (!current()) return
      vs.value.expanded = vs.value.expanded.filter(path => !isWithin(path, dir))
      listings.value = omit(listings.value, dir)
      if (roots.value.some(root => root.path === dir)) rootsError.value = errorText(error)
    }
  })

  const refresh = createSharedRead(async (): Promise<void> => {
    if (remote.value) return
    if (!roots.value.length) return methods.loadRoots()
    await Promise.all([methods.loadTree(), tabs.readSelected(true)])
  })

  const methods = {
    async loadRoots() {
      const id = reader()
      if (!id) return
      const version = revision
      rootsError.value = undefined
      try {
        const next = await workspace.roots(id)
        if (revision !== version) return
        roots.value = next
        if (!vs.value.expanded.length && next[0]) vs.value.expanded = [next[0].path]
        await methods.loadTree()
      } catch (error) {
        if (revision === version) rootsError.value = errorText(error)
      }
    },
    async loadTree() {
      await Promise.all([...vs.value.expanded.map(directories.read), methods.loadStatus()])
    },
    async loadStatus() {
      const id = reader()
      if (!id) return
      const version = revision
      const seen = new Set<string>()
      const merged: Record<string, GitStatus> = {}
      for (const root of roots.value) {
        if (!root.gitRoot || seen.has(root.gitRoot)) continue
        seen.add(root.gitRoot)
        try {
          Object.assign(merged, (await workspace.gitStatus(id, root.path)).files)
        } catch {
          if (version !== revision) return
          continue
        }
        if (version !== revision) return
      }
      status.value = merged
    },
    invalidate() {
      revision++
      directories.invalidate()
      refresh.invalidate()
      tabs.invalidate()
    },
    async reset() {
      methods.invalidate()
      if (vs.value.cwd !== cwd.value) {
        vs.value.cwd = cwd.value
        vs.value.expanded = []
      }
      const version = revision
      roots.value = []
      rootsError.value = undefined
      listings.value = {}
      status.value = {}
      await methods.loadRoots()
      if (version === revision) await tabs.readSelected()
    },
    expandDirectories(paths: string[]) {
      const expanded = new Set(vs.value.expanded)
      for (const path of paths) expanded.add(path)
      if (expanded.size !== vs.value.expanded.length) vs.value.expanded = [...expanded]
      return Promise.all(paths.filter(path => !listings.value[path]).map(directories.read))
    },
    expand(path: string) {
      void methods.expandDirectories([path])
    },
    toggle(row: TreeRow) {
      if (vs.value.expanded.includes(row.path)) vs.value.expanded = vs.value.expanded.filter(path => path !== row.path)
      else methods.expand(row.path)
    },
    async reveal(path: string) {
      const dirs = ancestorsToExpand(path, roots.value)
      if (!dirs.length) return false
      const version = revision
      await methods.expandDirectories(dirs)
      return version === revision
    }
  }

  const filter = useFileFilter(session, roots, listings)
  const finishedWrites = computed<string>(() => session().items
    .filter((item): item is ToolItem => item.kind === 'tool' && item.status !== 'running' && writtenPaths(item).length > 0)
    .map(item => item.id)
    .join(','))
  let writeTimer: ReturnType<typeof setTimeout> | undefined
  let poll: ReturnType<typeof setInterval> | undefined
  // A move reopens the session even when a previously missing folder has the same path.
  watch([session, sid, cwd, remote, () => connection.version], methods.reset, { immediate: true })
  watch(() => settings.value.showIgnored, () => {
    directories.invalidate()
    listings.value = {}
    void Promise.all(vs.value.expanded.map(directories.read))
  })
  watch(finishedWrites, () => {
    clearTimeout(writeTimer)
    writeTimer = setTimeout(refresh.read, 300)
  })
  watch(() => session().meta.status, (next, previous) => {
    if (previous === 'working' && next !== 'working') void refresh.read()
  })
  onMounted(() => {
    poll = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh.read()
    }, FILES_REFRESH)
  })
  onBeforeUnmount(() => {
    methods.invalidate()
    clearInterval(poll)
    clearTimeout(writeTimer)
  })

  return {
    sid, remote, settings, vs, roots, rootsError, rows, status,
    ...tabs.controls,
    ...filter,
    refresh: refresh.read,
    reveal: methods.reveal,
    expand: methods.expand,
    toggle: methods.toggle
  }
}
