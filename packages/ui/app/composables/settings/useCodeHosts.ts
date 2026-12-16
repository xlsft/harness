import { computed, ref, shallowRef } from 'vue'
import { useConnectionDirectory } from './useConnectionDirectory'
import type { CliView, ConnectionView, UserConnectionView } from '~/lib/vcs/types'
import { useCodeHostForms } from './useCodeHostForms'
import { useConnectionStore } from '~/stores/connection.store'
import { useCodeHostAuthorization } from './useConnectionAuthorization'

type Group = 'clis' | 'accounts'

/** @returns Independent CLI and account reads, browser authorization and shared connection editors. */
export function useCodeHosts() {
  const vcs = useVcsStore()
  const users = useUsersStore()
  const connection = useConnectionStore()
  const clis = shallowRef<CliView[]>([])
  const accounts = shallowRef<UserConnectionView[]>([])
  const connections = shallowRef<ConnectionView[]>([])
  const isAdmin = ref<boolean>(false)
  const loaded = ref<Partial<Record<Group, boolean>>>({})
  const directory = useConnectionDirectory(() => connection.version, refreshGroups, reset)
  const { error, refresh } = directory
  const authorization = useCodeHostAuthorization(refresh, error)
  const { reset: resetForms, ...forms } = useCodeHostForms(directory, authorization)
  const pending = computed<boolean>(() => directory.pending('global'))

  function reset() {
    resetForms()
    clis.value = []
    accounts.value = []
    connections.value = []
    isAdmin.value = false
    loaded.value = {}
  }

  function load(group: Group, read: (signal: AbortSignal) => Promise<void>) {
    return directory.read(group, async (signal) => {
      try {
        await read(signal)
      } finally {
        if (!signal.aborted) loaded.value[group] = true
      }
    })
  }

  async function refreshGroups() {
    if (!vcs.connected) return
    await Promise.all([
      load('clis', async (signal) => {
        const tools = await vcs.clis()
        if (!signal.aborted) clis.value = tools
      }),
      load('accounts', async (signal) => {
        // A failed role lookup still allows the personal directory to render.
        const [rows, admin] = await Promise.all([vcs.userConnections(), users.isAdmin().catch(() => false)])
        if (signal.aborted) return
        accounts.value = rows
        isAdmin.value = admin
        const global = admin ? await vcs.connections() : []
        if (!signal.aborted) connections.value = global
      })
    ])
  }

  function removeConnection(id: string) {
    return directory.change('global', () => vcs.deleteConnection(id))
  }

  return { clis, accounts, connections, isAdmin, error, loaded, authorization, pending, removeConnection, refresh, ...forms }
}
