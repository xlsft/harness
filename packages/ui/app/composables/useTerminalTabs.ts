import { computed, onMounted, ref, watch } from 'vue'
import type { SessionMeta } from '~/lib/session/types'
import type { TerminalConnectionState } from '~/lib/terminal/connection'
import type { TerminalInfo } from '~/lib/terminal/types'
import { errorText } from '~/lib/error'
import { useTerminalStore } from '~/stores/terminal.store'
import { usePanes } from './usePanes'
import { useTerminalRequests } from './useTerminalRequests'
import { useShow } from './useShow'

interface TerminalTab { info: TerminalInfo, ticket?: string, exitCode?: number, state?: TerminalConnectionState }

/**
 * Binds the terminal tabs to one mounted pane. Closing a tab kills its shell.
 * Closing the pane leaves the session's shells available on the next mount.
 * @param session Current session identity and location.
 * @returns Tab selection, connection metadata and shell commands.
 */
export function useTerminalTabs(session: () => Pick<SessionMeta, 'id' | 'remote'>) {
  const store = useTerminalStore()
  const toast = useToast()
  const { closePane } = usePanes()
  const { request } = useTerminalRequests()
  const { target: showTarget } = useShow()

  const state = ref<{
    tabs: TerminalTab[]
    selected?: string
    error?: string
  }>({ tabs: [] })
  const remote = computed<boolean>(() => session().remote)
  const tab = computed<TerminalTab | undefined>(() => state.value.tabs.find(t => t.info.id === state.value.selected))

  async function create(cwd?: string) {
    if (!store.connected || remote.value) return
    try {
      const sessionId = session().id
      const { terminal, ticket } = await store.create(sessionId, cwd)
      if (sessionId !== session().id) return
      state.value.tabs.push({ info: terminal, ticket })
      state.value.selected = terminal.id
      state.value.error = undefined
      return terminal.id
    } catch (e) {
      state.value.error = errorText(e)
    }
  }

  const asTab = (info: TerminalInfo): TerminalTab => ({ info, exitCode: info.running ? undefined : info.exitCode })

  // The session's terminals that still exist (they outlive the pane); a new one when there are none.
  let loaded = false
  let wanted = ''
  async function load() {
    loaded = false
    if (!store.connected || remote.value) return
    try {
      const sessionId = session().id
      const list = await store.list(sessionId)
      if (sessionId !== session().id) return
      state.value.tabs = list.map(asTab)
      state.value.selected = state.value.tabs.at(-1)?.info.id
      loaded = true
      if (wanted) await reveal(wanted)
      if (!state.value.tabs.length && !request.value) await create()
    } catch (e) {
      state.value.error = errorText(e)
    }
  }
  onMounted(load)
  watch(() => session().id, load)

  // Brings up a tab the agent started or a tool row links to: it may be newer than the list, or long gone.
  async function reveal(id: string) {
    wanted = ''
    if (!state.value.tabs.some(t => t.info.id === id) && store.connected) {
      const sessionId = session().id
      const list = await store.list(sessionId)
      if (sessionId !== session().id) return
      for (const info of list) {
        if (!state.value.tabs.some(t => t.info.id === info.id)) state.value.tabs.push(asTab(info))
      }
    }
    if (state.value.tabs.some(t => t.info.id === id)) state.value.selected = id
    else toast.add({ title: tt('That terminal tab has ended'), color: 'neutral' })
  }
  watch(showTarget, (t) => {
    if (t?.kind !== 'terminal') return
    showTarget.value = null
    if (loaded) reveal(t.terminalId).catch(e => state.value.error = errorText(e))
    else wanted = t.terminalId
  }, { immediate: true })

  watch(request, (r) => {
    if (r) {
      create(r.cwd)
      request.value = null
    }
  }, { immediate: true })

  async function closeTab(id: string) {
    const i = state.value.tabs.findIndex(t => t.info.id === id)
    if (i < 0) return
    state.value.tabs.splice(i, 1)
    if (state.value.selected === id) state.value.selected = state.value.tabs[Math.max(0, i - 1)]?.info.id
    try {
      await store.close(id)
    } catch { /* already gone */ }
    if (!state.value.tabs.length) closePane('terminal')
  }

  // An exited shell: a new one in the same folder takes its place.
  async function restart() {
    const t = tab.value
    if (!t || !store.connected) return
    const id = t.info.id
    if (!await create(t.info.cwd)) return
    const i = state.value.tabs.findIndex(x => x.info.id === id)
    if (i >= 0) state.value.tabs.splice(i, 1)
    try {
      await store.close(id)
    } catch (e) {
      state.value.error = errorText(e)
    }
  }

  return { state, tab, remote, create, closeTab, restart }
}
