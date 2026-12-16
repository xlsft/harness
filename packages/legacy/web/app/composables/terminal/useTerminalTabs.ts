import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { SessionMeta } from '~/lib/session/types'
import type { TerminalConnectionState } from '~/lib/terminal/connection'
import type { TerminalInfo } from '~/gen/harness/agent/v1/terminal_pb'
import { errorText } from '~/lib/error'
import { useConnectionStore } from '~/stores/connection.store'
import { useTerminalStore } from '~/stores/terminal.store'
import { usePanes } from '~/composables/panes/usePanes'
import { useTerminalRequests } from './useTerminalRequests'
import { useShow } from '~/composables/panes/useShow'

interface TerminalTab {
  info: TerminalInfo
  ticket?: string
  exitCode?: number
  state?: TerminalConnectionState
  restarting?: boolean
}

interface TerminalState {
  tabs: TerminalTab[]
  selected?: string
  error?: string
  loading?: boolean
  wanted?: string
  pending: number
  revision: number
  closed: Set<string>
}

function createState(): TerminalState {
  return { tabs: [], pending: 0, revision: 0, closed: new Set() }
}

/**
 * Binds the terminal tabs to one mounted pane. Closing a tab kills its shell.
 * Closing the pane leaves the session's shells available on the next mount.
 * @param session Current session identity and location.
 * @returns Tab selection, connection metadata and shell commands.
 */
export function useTerminalTabs(session: () => Pick<SessionMeta, 'id' | 'remote'>) {
  const store = useTerminalStore()
  const connection = useConnectionStore()
  const toast = useToast()
  const { closePane } = usePanes()
  const { request } = useTerminalRequests()
  const { target } = useShow()

  // A new state object invalidates all work of the previous session, including A → B → A.
  const state = ref<TerminalState>(createState())

  const methods = {
    // A list can overlap a create or a close. Keep tickets, exit state and local selection.
    merge(list: TerminalInfo[]) {
      const current = state.value
      const local = new Map(current.tabs.map(t => [t.info.terminalId, t]))
      const restored: TerminalTab[] = []
      for (const info of list) {
        if (current.closed.has(info.terminalId)) continue
        restored.push(local.get(info.terminalId) ?? { info, exitCode: info.running ? undefined : info.exitCode })
        local.delete(info.terminalId)
      }
      current.tabs = [...restored, ...local.values()]
      current.selected ??= current.tabs.at(-1)?.info.terminalId
    },
    async load() {
      state.value = createState()
      if (!connection.version || remote.value) return
      const current = state.value
      current.loading = true
      try {
        const list = await store.list(session().id)
        if (current !== state.value) return
        methods.merge(list)
        current.loading = undefined
        if (current.wanted) {
          const wanted = current.wanted
          current.wanted = undefined
          await methods.reveal(wanted)
        }
        // A folder request or an explicit create already owns the first shell.
        if (current === state.value && !current.tabs.length && !current.pending && !current.error && !current.closed.size) await methods.create()
      } catch (cause) {
        if (current === state.value && !current.revision) current.error = errorText(cause)
      } finally {
        current.loading = undefined
      }
    },
    async create(cwd?: string) {
      if (!connection.version || remote.value) return
      const current = state.value
      const revision = ++current.revision
      current.wanted = undefined
      current.pending++
      try {
        const { terminal, ticket } = await store.create(session().id, cwd)
        if (!terminal || current !== state.value || current.closed.has(terminal.terminalId)) return
        const existing = current.tabs.find(t => t.info.terminalId === terminal.terminalId)
        if (existing) existing.ticket = ticket
        else current.tabs.push({ info: terminal, ticket })
        if (current.revision === revision || !current.selected) current.selected = terminal.terminalId
        if (current.revision === revision) current.error = undefined
        return terminal.terminalId
      } catch (cause) {
        if (current === state.value && current.revision === revision) current.error = errorText(cause)
      } finally {
        current.pending--
      }
    },
    async reveal(id: string) {
      if (!connection.version || remote.value) return
      const current = state.value
      if (current.loading) {
        current.wanted = id
        return
      }
      const revision = ++current.revision
      current.pending++
      try {
        if (!current.tabs.some(t => t.info.terminalId === id)) {
          const list = await store.list(session().id)
          if (current !== state.value || current.revision !== revision) return
          methods.merge(list)
        }
        if (current.tabs.some(t => t.info.terminalId === id)) current.selected = id
        else if (!current.closed.has(id)) toast.add({ title: tt('That terminal tab has ended'), color: 'neutral' })
      } catch (cause) {
        if (current === state.value && current.revision === revision) current.error = errorText(cause)
      } finally {
        current.pending--
      }
    },
    async closeTab(id: string) {
      const current = state.value
      const i = current.tabs.findIndex(t => t.info.terminalId === id)
      if (i < 0) return
      current.closed.add(id)
      current.tabs.splice(i, 1)
      const last = !current.tabs.length
      if (current.selected === id) current.selected = current.tabs[Math.max(0, i - 1)]?.info.terminalId
      try {
        await store.killTerminal({ terminalId: id })
      } catch { /* A shell may already have ended. */ }
      if (last && current === state.value && !current.tabs.length && !current.pending) closePane('terminal')
    },
    async restart() {
      const current = state.value
      const previous = tab.value
      if (!previous || previous.restarting) return
      previous.restarting = true
      try {
        const replacement = await methods.create(previous.info.cwd)
        if (replacement && current === state.value) await methods.closeTab(previous.info.terminalId)
      } finally {
        previous.restarting = undefined
      }
    }
  }

  const remote = computed<boolean>(() => session().remote)
  const tab = computed<TerminalTab | undefined>(() => state.value.tabs.find(t => t.info.terminalId === state.value.selected))
  const selected = computed<string | undefined>({
    get: () => state.value.selected,
    set: (id) => {
      state.value.revision++
      state.value.selected = id
    }
  })

  onMounted(() => {
    // A new client can reuse both session and terminal IDs without a disconnected render.
    watch([() => session().id, remote, () => connection.version], methods.load, { immediate: true, flush: 'sync' })
    watch(target, (value) => {
      if (value?.kind !== 'terminal') return
      target.value = null
      void methods.reveal(value.terminalId)
    }, { immediate: true })
    watch(request, (value) => {
      if (!value) return
      request.value = null
      void methods.create(value.cwd)
    }, { immediate: true })
  })
  onBeforeUnmount(() => {
    state.value = createState()
  })

  return { state, tab, remote, selected, create: methods.create, closeTab: methods.closeTab, restart: methods.restart }
}
