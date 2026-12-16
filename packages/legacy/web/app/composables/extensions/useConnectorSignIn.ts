import { computed } from 'vue'
import { useConnectionActions } from '~/composables/connections/useConnectionActions'
import { waitForPoll } from '~/lib/poll'
import { GetOAuthFlowResponse_State as Flow } from '~/lib/mcp/types'
import { useConnectionStore } from '~/stores/connection.store'
import { useExtensionsStore } from '~/stores/extensions.store'
import { openExternal } from '~~/modules/platform/desktop'

const CONNECTOR_POLL_MS = 2000

/**
 * Follow the selected connector's browser sign-in while its detail sheet is active.
 * @param serverId ID of the connector currently shown.
 * @param changed Refresh the connector after successful authorization.
 * @param failed Present the current attempt's error.
 * @returns The sign-in action and pending indicator.
 */
export function useConnectorSignIn(serverId: () => string, changed: () => void, failed: (message: string) => void) {
  const store = useExtensionsStore()
  const connection = useConnectionStore()
  const { run, busy } = useConnectionActions(() => [connection.version, serverId()], (_, message) => failed(message))
  const signingIn = computed(() => busy(serverId()))

  function signIn() {
    const id = serverId()
    return run(id, async (signal) => {
      const flow = await store.startOAuth({ serverId: id })
      if (signal.aborted) return
      await openExternal(flow.authorizationUrl)
      while (!signal.aborted) {
        await waitForPoll(signal, CONNECTOR_POLL_MS)
        if (signal.aborted) return
        const status = await store.getOAuthFlow({ flowId: flow.flowId })
        if (signal.aborted) return
        if (status.state === Flow.COMPLETED) return changed()
        if (status.state !== Flow.PENDING) throw new Error(status.errorMessage || 'The sign-in did not finish')
      }
    })
  }

  return { signIn, signingIn }
}
