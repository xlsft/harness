import { computed } from 'vue'
import { AuthState } from '~/gen/harness/mcp/v1/mcp_pb'
import { canSignIn, McpServerSource, stateView, type McpRule, type McpServerEntry } from '~/lib/mcp/types'
import { useConnectorSignIn } from './useConnectorSignIn'
import { useConnectorChanges } from './useConnectorChanges'

/**
 * Bind connector controls to the server and folder currently being inspected.
 * @param props Installed server and project folder.
 * @param changed Refresh the catalog on success.
 * @param failed Show an error on the active connector.
 * @returns Server state, sign-in progress and actions for the detail panel.
 */
export function useConnectorServer(props: { entry: McpServerEntry, folder: string }, changed: () => void, failed: (message: string) => void) {
  const store = useExtensionsStore()
  const server = computed(() => props.entry.server!)
  const state = computed(() => stateView(props.entry))
  const connected = computed<boolean>(() => server.value.auth?.state === AuthState.CONNECTED)
  const signInAvailable = computed<boolean>(() => canSignIn(props.entry))
  const { change, pending: busy } = useConnectorChanges(() => [server.value.id, props.folder], changed, failed)
  const { signIn, signingIn } = useConnectorSignIn(() => server.value.id, changed, failed)

  const actions = {
    toggle: (enabled: boolean) => change(() => store.setServerEnabled(server.value, enabled)),
    remove: () => change(() => store.deleteMcpServer({ serverId: server.value.id })),
    approve: (approved: boolean) => change(() => store.setServerApproval(server.value.id, props.folder, approved)),
    signOut: () => change(() => store.revokeAuth({ serverId: server.value.id })),
    setRule(tool: string, value: string) {
      const rule = (value === 'none' ? '' : value) as McpRule
      return change(() => store.setMcpToolRule({ server: server.value.name, tool, rule, deviceLocal: props.entry.source === McpServerSource.DEVICE }))
    }
  }

  return { server, state, connected, signInAvailable, busy, signIn, signingIn, actions }
}
