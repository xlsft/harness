import { onScopeDispose, ref, shallowReactive, watch, type Ref } from 'vue'
import { tt } from '~~/modules/locales/runtime'
import { openExternal } from '~~/modules/platform/desktop'
import { postGitHubManifest } from '~~/modules/platform/github'
import { errorText } from '~/lib/error'
import type { TrackerConnection } from '~/lib/issues/types'
import type { ConnectionView, UserConnectionView, VcsApi } from '~/lib/vcs/types'
import { useConnectionStore } from '~/stores/connection.store'
import { useTrackersStore } from '~/stores/trackers.store'
import { useVcsStore } from '~/stores/vcs.store'

const AUTH_POLL_MS = 1500
const AUTH_CODE_HOST_TIMEOUT_MS = 5 * 60_000

function waitForPoll(signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel)
      resolve()
    }, AUTH_POLL_MS)
    function cancel() {
      clearTimeout(timer)
      resolve()
    }
    signal.addEventListener('abort', cancel, { once: true })
  })
}

function useConnectionActions(version: () => number, report: (id: string, message: string) => void) {
  const pending = shallowReactive(new Map<string, AbortController>())

  function cancel() {
    for (const controller of pending.values()) controller.abort()
    pending.clear()
  }
  watch(version, cancel, { flush: 'sync' })
  onScopeDispose(cancel)

  async function run(id: string, action: (signal: AbortSignal) => Promise<void>, operation: 'authorize' | 'test' | 'manifest' = 'authorize') {
    const key = operation + ':' + id
    if (operation === 'manifest' && pending.has(key)) return false
    pending.get(key)?.abort()
    const controller = new AbortController()
    pending.set(key, controller)
    try {
      await action(controller.signal)
      return !controller.signal.aborted
    } catch (cause) {
      if (!controller.signal.aborted) report(id, errorText(cause))
      return false
    } finally {
      if (!controller.signal.aborted) pending.delete(key)
    }
  }

  return { run, busy: (id: string) => pending.has('authorize:' + id) }
}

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
  const { run } = useConnectionActions(() => store.connection, (id, message) => {
    notes.value[id] = message
  })
  watch(() => store.connection, () => {
    notes.value = {}
  }, { flush: 'sync' })

  function authorize({ id, scope }: Pick<TrackerConnection, 'id' | 'scope'>) {
    return run(id, async (signal) => {
      const { url, flowId } = await start(scope, id)
      if (signal.aborted) return
      await openExternal(url)
      if (signal.aborted) return
      notes.value[id] = tt('Waiting for the browser…')
      // Company connections finish on the server without a local flow ID.
      if (!flowId) return
      while (!signal.aborted) {
        const status = await store.oauthStatus(flowId)
        if (signal.aborted) return
        if (status.done) {
          notes.value[id] = status.error || tt('Authorized')
          return refresh()
        }
        await waitForPoll(signal)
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
    connect({ id }: Pick<UserConnectionView, 'id'>) {
      return run(id, async (signal) => {
        error.value = ''
        const start = await store.startAuth(id)
        if (signal.aborted) return
        await openExternal(start.authorizationUrl)
        const deadline = Date.now() + AUTH_CODE_HOST_TIMEOUT_MS
        while (!signal.aborted && Date.now() < deadline) {
          const status = await store.authStatus(id, start.flowId)
          if (signal.aborted) return
          if (status.state === 'connected') break
          if (status.state === 'error') throw new Error(status.error || 'The authorization failed')
          await waitForPoll(signal)
        }
        if (!signal.aborted) await refresh()
      })
    },
    disconnect({ id }: Pick<UserConnectionView, 'id'>) {
      return run(id, async (signal) => {
        await store.revokeAuth(id)
        if (!signal.aborted) await refresh()
      })
    },
    install({ installUrl }: Pick<ConnectionView, 'installUrl'>) {
      return openExternal(installUrl)
    },
    registerGitHubApp(input: Parameters<VcsApi['gitHubManifest']>[0]) {
      return run('github', async (signal) => {
        error.value = ''
        const manifest = await store.gitHubManifest({
          baseUrl: input.baseUrl.trim(),
          organization: input.organization.trim(),
          appName: input.appName.trim()
        })
        if (!signal.aborted) postGitHubManifest(manifest)
      }, 'manifest')
    }
  }
}
