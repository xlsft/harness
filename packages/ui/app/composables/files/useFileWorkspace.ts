import { errorText } from '~/lib/error'
import { createSharedRead } from '~/lib/sharedRead'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useConnectionStore } from '~/stores/connection.store'
import { useFilesStore } from '~/stores/files.store'
import type { SessionState, ToolItem } from '~/lib/session/types'
import type { FileContent, FileEntry, FileRoot, GitStatus } from '~/lib/files/types'
import { ancestorsToExpand, buildRows, isWithin, writtenPaths, type TreeRow } from '~/lib/files/tree'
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
interface Tab { path: string, pinned: boolean }
interface ViewState {
  cwd: string
  tabs: Tab[]
  selected: string
  expanded: string[]
  // Markdown and SVG files shown as source.
  source: Record<string, boolean>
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
  const contents = ref<Record<string, FileContent>>({})
  const readErrors = ref<Record<string, string>>({})
  const reading = ref<Record<string, boolean>>({})

  const rows = computed<TreeRow[]>(() => buildRows({ roots: roots.value, listings: listings.value, expanded: new Set(vs.value.expanded), status: status.value }))
  const state = { version: 0, directories: new Map<string, Promise<void>>() }
  const reads = new Map<string, symbol>()

  const refresh = createSharedRead(async (): Promise<void> => {
    if (remote.value) return
    if (!roots.value.length) return methods.loadRoots()
    await Promise.all([...vs.value.expanded.map(methods.loadDir), methods.loadStatus(), methods.read(vs.value.selected)])
  })

  const methods = {
    async loadRoots() {
      if (!connection.version || remote.value) return
      const version = state.version
      rootsError.value = undefined
      try {
        const next = await workspace.roots(sid.value)
        if (state.version !== version) return
        roots.value = next
        if (!vs.value.expanded.length && next[0]) vs.value.expanded = [next[0].path]
        await Promise.all([...vs.value.expanded.map(methods.loadDir), methods.loadStatus()])
      } catch (error) {
        if (state.version === version) rootsError.value = errorText(error)
      }
    },
    async loadDir(dir: string) {
      if (!connection.version || remote.value) return
      const pending = state.directories
      if (pending.has(dir)) return pending.get(dir)
      const request = methods.fetchDir(dir)
      pending.set(dir, request)
      try {
        await request
      } finally {
        pending.delete(dir)
      }
    },
    async fetchDir(dir: string) {
      const listing = state.directories
      try {
        const result = await workspace.list(sid.value, dir, { showIgnored: settings.value.showIgnored })
        if (listing === state.directories) listings.value = { ...listings.value, [dir]: result.entries }
      } catch (error) {
        if (listing !== state.directories) return
        vs.value.expanded = vs.value.expanded.filter(path => !isWithin(path, dir))
        listings.value = omit(listings.value, dir)
        if (roots.value.some(root => root.path === dir)) rootsError.value = errorText(error)
      }
    },
    async loadStatus() {
      if (!connection.version || remote.value) return
      const version = state.version
      const seen = new Set<string>()
      const merged: Record<string, GitStatus> = {}
      for (const root of roots.value) {
        if (!root.gitRoot || seen.has(root.gitRoot)) continue
        seen.add(root.gitRoot)
        try {
          Object.assign(merged, (await workspace.gitStatus(sid.value, root.path)).files)
        } catch {
          if (version !== state.version) return
          continue
        }
        if (version !== state.version) return
      }
      status.value = merged
    },
    async read(path: string) {
      if (!connection.version || !path || remote.value) return
      const token = Symbol(path)
      reads.set(path, token)
      reading.value[path] = true
      try {
        const result = await workspace.read(sid.value, path, { ifNoneMatch: contents.value[path]?.etag })
        if (reads.get(path) !== token) return
        if (!result.notModified) contents.value[path] = result
        readErrors.value = omit(readErrors.value, path)
      } catch (error) {
        if (reads.get(path) === token) readErrors.value[path] = errorText(error)
      } finally {
        if (reads.get(path) === token) {
          reads.delete(path)
          reading.value = omit(reading.value, path)
        }
      }
    },
    invalidate() {
      state.version++
      state.directories = new Map()
      refresh.invalidate()
      reads.clear()
    },
    async reset() {
      methods.invalidate()
      if (vs.value.cwd !== cwd.value) {
        vs.value.cwd = cwd.value
        vs.value.expanded = []
      }
      const version = state.version
      roots.value = []
      rootsError.value = undefined
      listings.value = {}
      status.value = {}
      contents.value = {}
      readErrors.value = {}
      reading.value = {}
      await methods.loadRoots()
      if (version === state.version) await methods.read(vs.value.selected)
    },
    expand(path: string) {
      if (!vs.value.expanded.includes(path)) vs.value.expanded = [...vs.value.expanded, path]
      if (!listings.value[path]) void methods.loadDir(path)
    },
    toggle(row: TreeRow) {
      if (vs.value.expanded.includes(row.path)) vs.value.expanded = vs.value.expanded.filter(path => path !== row.path)
      else methods.expand(row.path)
    },
    async reveal(path: string) {
      const dirs = ancestorsToExpand(path, roots.value)
      if (!dirs.length) return false
      const version = state.version
      vs.value.expanded = [...new Set([...vs.value.expanded, ...dirs])]
      await Promise.all(dirs.filter(dir => !listings.value[dir]).map(methods.loadDir))
      return version === state.version
    },
    openFile(path: string, pin = false) {
      const tabs = vs.value.tabs
      const at = tabs.findIndex(t => t.path === path)
      if (at >= 0) {
        if (pin) tabs[at]!.pinned = true
      } else {
        // A preview tab (not pinned) is replaced by the next one.
        const preview = tabs.findIndex(t => !t.pinned)
        if (preview >= 0 && !pin) tabs.splice(preview, 1, { path, pinned: false })
        else tabs.push({ path, pinned: pin })
      }
      vs.value.selected = path
      void methods.read(path)
    },

    selectTab(path: string) {
      vs.value.selected = path
      void methods.read(path)
    },

    closeTab(path: string) {
      const tabs = vs.value.tabs
      const i = tabs.findIndex(t => t.path === path)
      if (i < 0) return
      tabs.splice(i, 1)
      if (vs.value.selected === path) {
        const next = tabs[Math.min(i, tabs.length - 1)]
        vs.value.selected = next?.path ?? ''
        if (next) void methods.read(next.path)
      }
      reads.delete(path)
      reading.value = omit(reading.value, path)
      readErrors.value = omit(readErrors.value, path)
      contents.value = omit(contents.value, path)
    }
  }

  const selectedContent = computed<FileContent | null>(() => contents.value[vs.value.selected] ?? null)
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
    state.directories = new Map()
    listings.value = {}
    void Promise.all(vs.value.expanded.map(methods.loadDir))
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
    sid, remote, settings, vs, roots, rootsError, rows, status, reading, readErrors, selectedContent,
    ...filter,
    refresh: refresh.read,
    reveal: methods.reveal,
    expand: methods.expand,
    toggle: methods.toggle,
    openFile: methods.openFile,
    selectTab: methods.selectTab,
    closeTab: methods.closeTab
  }
}
