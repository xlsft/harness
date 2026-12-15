import { create } from '@bufbuild/protobuf'
import { computed, onScopeDispose, ref, watch } from 'vue'
import { RecentFolderSchema, type Branch, type RecentFolder } from '~/gen/harness/agent/v1/agent_pb'
import { useEnvironmentStore } from '~/stores/environment.store'
import { useConnectionStore } from '~/stores/connection.store'
import { useSessionStore } from '~/stores/session.store'
import { fileMentionOptions, folderLookup, type MenuOption } from '~/utils/composer'
import { isDesktop, pickFolder } from '~~/modules/platform/desktop'
import { tt } from '~~/modules/locales/runtime'

const FOLDER_HISTORY = 'harness-recent-cwds'
const FOLDER_LIMIT = 20

/** Manage the selected workspace and its worktree choices for one new-session draft.
 * @param initial Initial directory from the route or editor.
 * @param browse Open the platform folder picker for an empty mention.
 * @returns Folder choices, repository state and mention suggestions scoped to this draft.
 */
export function useSessionFolder(initial: string, browse: () => void) {
  const environment = useEnvironmentStore()
  const connection = useConnectionStore()
  const session = useSessionStore()
  const cwd = ref<string>(initial)
  const folders = ref<RecentFolder[]>([])
  const branches = ref<Branch[]>([])
  const current = ref<string>('')
  const baseRef = ref<string>('')
  const fromPr = ref<string>('')
  const browsing = ref<boolean>(false)
  let picker: symbol | undefined

  const methods = {
    name(path: string) {
      return path.replace(/\/+$/, '').split('/').pop() || path
    },
    create(path: string) {
      return create(RecentFolderSchema, { path, name: methods.name(path), exists: true })
    },
    include(path: string) {
      if (path && !folders.value.some(folder => folder.path === path)) folders.value.unshift(methods.create(path))
    },
    select(path: string) {
      methods.cancelPicker()
      cwd.value = path
      methods.include(path)
    },
    cancelPicker() {
      picker = undefined
      browsing.value = false
    },
    async pick(): Promise<boolean> {
      if (picker || browsing.value) return false
      if (!isDesktop()) {
        browsing.value = true
        return false
      }
      // A native dialog can outlive the draft or a subsequent explicit selection.
      const request = Symbol()
      picker = request
      try {
        const path = await pickFolder(cwd.value)
        if (picker !== request || !path) return false
        methods.select(path)
        return true
      } catch (error) {
        if (picker !== request) return false
        throw error
      } finally {
        if (picker === request) picker = undefined
      }
    },
    history(): string[] {
      try {
        const paths: unknown = JSON.parse(localStorage.getItem(FOLDER_HISTORY) ?? '[]')
        return Array.isArray(paths) ? paths.filter(path => typeof path === 'string') : []
      } catch {
        return []
      }
    },
    remember(path: string) {
      if (!path) return
      const recent = [path, ...methods.history().filter(previous => previous !== path)]
      try {
        localStorage.setItem(FOLDER_HISTORY, JSON.stringify(recent.slice(0, FOLDER_LIMIT)))
      } catch {
        // Storage may be disabled. The client still tracks recent folders.
      }
    },
    async load() {
      const version = connection.version
      let recent: RecentFolder[]
      try {
        recent = await environment.listRecentFolders()
      } catch {
        const paths = [...methods.history(), ...session.sessionList.map(item => item.meta.cwd)]
        recent = [...new Set(paths.filter(Boolean))].map(methods.create)
      }
      if (version !== connection.version) return
      folders.value = [...recent]
      methods.include(cwd.value)
    }
  }

  const suggest = computed<(query: string) => Promise<MenuOption[]>>(() => {
    const folder = cwd.value
    return async (query) => {
      if (!folder) return [{ key: 'choose-folder', label: tt('Choose folder…'), detail: 'to mention what is in it', icon: 'folder', iconCls: 'text-muted', run: browse }]
      const { dir, sub, match } = folderLookup(folder, query)
      try {
        const { entries } = await environment.listDirectory(dir)
        if (cwd.value !== folder) return []
        return fileMentionOptions(entries.filter(entry => entry.name.toLowerCase().includes(match)).slice(0, 8).map(entry => `${sub}${entry.name}/`))
      } catch {
        return []
      }
    }
  })

  watch([cwd, () => connection.version], async ([path, version], _, cleanup) => {
    methods.cancelPicker()
    branches.value = []
    current.value = ''
    baseRef.value = ''
    fromPr.value = ''
    if (!path || !version) return
    let active = true
    cleanup(() => {
      active = false
    })
    try {
      const result = await environment.listBranches(path)
      if (!active) return
      branches.value = result.branches
      current.value = result.current
    } catch {
      // Clients without a branch listing start worktrees at HEAD.
    }
  }, { immediate: true, flush: 'sync' })

  onScopeDispose(methods.cancelPicker, true)

  return {
    cwd, folders, branches, current, baseRef, fromPr, suggest, browsing,
    select: methods.select, pick: methods.pick, cancelPicker: methods.cancelPicker,
    load: methods.load, remember: methods.remember, name: methods.name
  }
}
