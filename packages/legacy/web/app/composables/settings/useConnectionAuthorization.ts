import { ref, watch, type Ref } from 'vue'
import { tt } from '~~/modules/locales/runtime'
import { openExternal } from '~~/modules/platform/desktop'
import { postGitHubManifest } from '~~/modules/platform/github'
import { useConnectionActions } from '~/composables/connections/useConnectionActions'
import { waitForPoll } from '~/lib/poll'
import type { TrackerConnection } from '~/lib/issues/types'
import { GetUserAuthStatusResponse_State as State, type Connection, type GetGitHubAppManifestRequest, type UserConnection } from '~/gen/harness/vcs/v1/vcs_pb'
import { useConnectionStore } from '~/stores/connection.store'
import { useTrackersStore } from '~/stores/trackers.store'
import { useVcsStore } from '~/stores/vcs.store'

const AUTH_POLL_MS = 1500
const AUTH_CODE_HOST_TIMEOUT_MS = 5 * 60_000

/**
 * Authorize an existing tracker or knowledge source in the system browser.
 * @param kind Select the connection's OAuth service.
 * @param refresh Reload the list after a device flow finishes.
 * @returns Test and sign-in actions with shared row feedback.
 */
export function useTrackerAuthorization(kind: 'tracker' | 'knowledge', refresh: () => Promise<void>) {
  const store = useTrackersStore()
  const start = kind === 'tracker' ? store.startOAuth : store.startKnowledgeOAuth
  const notes = ref<Record<string, string>>({})
  const { run, cancelAction } = useConnectionActions(() => store.connection, (id, message) => {
    notes.value[id] = message
  })
  watch(() => store.connection, () => {
    notes.value = {}
  }, { flush: 'sync' })

  function authorize({ id, scope }: Pick<TrackerConnection, 'id' | 'scope'>) {
    // A test of the previous credentials cannot describe the new sign-in.
    cancelAction(id, 'test')
    notes.value[id] = ''
    return run(id, async (signal) => {
      const { url, flowId } = await start(scope, id)
      if (signal.aborted) return
      await openExternal(url)
      if (signal.aborted) return
      // Company connections finish on the server without a local flow ID.
      if (!flowId) {
        notes.value[id] = tt('After signing in, click Test to check which account is connected.')
        return
      }
      notes.value[id] = tt('Waiting for the browser…')
      while (!signal.aborted) {
        const status = await store.getLocalTrackerOAuth({ flowId })
        if (signal.aborted) return
        if (status.done) {
          notes.value[id] = status.error || tt('Authorized')
          return refresh()
        }
        await waitForPoll(signal, AUTH_POLL_MS)
      }
    })
  }

  function test({ id, scope }: Pick<TrackerConnection, 'id' | 'scope'>) {
    return run(id, async (signal) => {
      notes.value[id] = tt('Testing…')
      const check = kind === 'tracker' ? store.testConnection : store.testKnowledgeConnection
      const result = await check(scope, { id })
      if (signal.aborted) return
      notes.value[id] = result.ok ? tt('Signed in as {0}', [result.displayName || result.login]) : result.error
      await refresh()
    }, 'test')
  }

  return { authorize, test, notes }
}

/**
 * Manage browser sign-in, revocation and GitHub App setup for code hosts.
 * @param refresh Reload accounts after a connection change or timeout.
 * @param error The code host page's shared error notice.
 * @returns Account actions and a per-account pending check.
 */
export function useCodeHostAuthorization(refresh: () => Promise<void>, error: Ref<string>) {
  const store = useVcsStore()
  const connection = useConnectionStore()
  const { run, busy } = useConnectionActions(() => connection.version, (_, message) => {
    error.value = message
  })

  return {
    busy,
    connect({ connectionId }: UserConnection) {
      return run(connectionId, async (signal) => {
        error.value = ''
        const start = await store.startUserAuth({ connectionId })
        if (signal.aborted) return
        await openExternal(start.authorizationUrl)
        const deadline = Date.now() + AUTH_CODE_HOST_TIMEOUT_MS
        while (!signal.aborted && Date.now() < deadline) {
          const status = await store.getUserAuthStatus({ connectionId, flowId: start.flowId })
          if (signal.aborted) return
          if (status.state === State.CONNECTED) return refresh()
          if (status.state === State.ERROR) throw new Error(status.error || 'The authorization failed')
          await waitForPoll(signal, AUTH_POLL_MS)
        }
        if (signal.aborted) return
        await refresh()
        if (!signal.aborted) error.value = tt('Sign-in was not confirmed within five minutes. Try signing in again.')
      })
    },
    disconnect({ connectionId }: UserConnection) {
      return run(connectionId, async (signal) => {
        await store.revokeUserAuth({ connectionId })
        if (!signal.aborted) await refresh()
      })
    },
    install({ installUrl }: Connection) {
      return openExternal(installUrl)
    },
    registerGitHubApp(input: GetGitHubAppManifestRequest) {
      return run('github', async (signal) => {
        error.value = ''
        const manifest = await store.getGitHubAppManifest({
          baseUrl: input.baseUrl.trim(),
          organization: input.organization.trim(),
          appName: input.appName.trim()
        })
        if (!signal.aborted) postGitHubManifest(manifest)
      }, 'manifest')
    }
  }
}
