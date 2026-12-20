import { computed, ref, shallowRef } from 'vue'
import { useConnectionDirectory } from './useConnectionDirectory'
import type { VcsDeviceCli } from '~/gen/harness/agent/v1/pr_create_pb'
import type { Connection, UserConnection } from '~/gen/harness/vcs/v1/vcs_pb'
import { useCodeHostForms } from './useCodeHostForms'
import { useConnectionStore } from '~/stores/connection.store'
import { useCodeHostAuthorization } from './useConnectionAuthorization'

type Group = 'clis' | 'accounts'

/**
 * @param serverOnly Skip device CLI discovery in the browser.
 * @returns Independent CLI and account reads, browser authorization and shared connection editors. */
export function useCodeHosts(serverOnly = false) {
  const vcs = useVcsStore()
  const users = useUsersStore()
  const connection = useConnectionStore()
  const clis = shallowRef<VcsDeviceCli[]>([])
  const accounts = shallowRef<UserConnection[]>([])
  const connections = shallowRef<Connection[]>([])
  const isAdmin = ref<boolean>(false)
  const loaded = ref<Partial<Record<Group, boolean>>>({})
  const directory = useConnectionDirectory(() => connection.version, refreshGroups, reset)
  const { error, refresh } = directory
  const authorization = useCodeHostAuthorization(refresh, error)
  const forms = useCodeHostForms(directory, authorization)
  const pending = computed<boolean>(() => directory.pending('global'))

  function reset() {
    forms.resetForms()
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
      !serverOnly && load('clis', async (signal) => {
        const { clis: tools } = await vcs.getVcsStatus({})
        if (!signal.aborted) clis.value = tools
      }),
      load('accounts', async (signal) => {
        // A failed role lookup still allows the personal directory to render.
        const [rows, admin] = await Promise.all([vcs.listUserConnections({}), users.isAdmin().catch(() => false)])
        if (signal.aborted) return
        accounts.value = rows.connections
        isAdmin.value = admin
        const global = admin ? (await vcs.listConnections({})).connections : []
        if (!signal.aborted) connections.value = global
      })
    ])
  }

  function removeConnection(id: string) {
    return directory.change('global', () => vcs.deleteConnection({ id }))
  }

  return { clis, accounts, connections, isAdmin, error, loaded, authorization, pending, removeConnection, refresh, ...forms }
}
