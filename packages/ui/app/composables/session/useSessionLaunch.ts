import { ref, type Ref } from 'vue'
import { repositoryKeyOf, type HostWorkView, type StartWork } from '~/lib/hosts/types'
import type { OutgoingAttachment } from '~/lib/session/attachments'
import { useHostsStore } from '~/stores/hosts.store'
import { useSessionStore } from '~/stores/session.store'
import { tt } from '~~/modules/locales/runtime'

const HOST_POLL_MS = 1000

/**
 * Hand a new session from its creation form to the transcript.
 * @param text Draft cleared once the host accepts the prompt.
 * @returns Submission state, host work controls and the completion paths for each destination.
 */
export function useSessionLaunch(text: Ref<string>) {
  const store = useSessionStore()
  const hosts = useHostsStore()
  const route = useRoute()
  const router = useRouter()
  const toast = useToast()
  const waiting = ref<string>('')
  const waitingWork = ref<HostWorkView | null>(null)
  const busy = ref<boolean>(false)
  const error = ref<string>('')
  const worktreeFailed = ref<boolean>(false)

  async function openSession(id: string, source: 'local' | 'host' | 'remote') {
    if (source === 'host') await store.refreshList()
    if (source === 'remote') {
      try {
        await store.refreshList()
      } catch {
        // The machine already returned an ID. A subsequent session poll can populate the sidebar.
      }
    }
    const { new: _new, cwd: _cwd, fork: _fork, draft: _draft, ...query } = route.query
    if (source === 'local') delete query.issue
    await router.replace({ query: { ...query, session: id } })
  }

  const methods = {
    async submit(start: () => Promise<void>, usingWorktree: () => boolean) {
      if (busy.value) return
      busy.value = true
      error.value = ''
      worktreeFailed.value = false
      try {
        await start()
      } catch (cause) {
        error.value = cause instanceof Error ? cause.message : String(cause)
        worktreeFailed.value = usingWorktree()
      } finally {
        busy.value = false
      }
    },

    async startHosted(input: Omit<StartWork, 'idempotencyKey'>) {
      const repositoryKey = repositoryKeyOf(input.repositoryKey)
      if (!repositoryKey) throw new Error('Name the repository, as host/owner/name.')
      let work = await hosts.start({ ...input, repositoryKey, idempotencyKey: crypto.randomUUID() })
      text.value = ''
      waiting.value = work.id
      waitingWork.value = work
      while (waiting.value === work.id && !work.sessionId && (work.state === 'queued' || work.state === 'preparing')) {
        await new Promise(resolve => setTimeout(resolve, HOST_POLL_MS))
        work = await hosts.get(work.id)
        waitingWork.value = work
      }
      waitingWork.value = null
      if (waiting.value !== work.id) return
      waiting.value = ''
      if (!work.sessionId) throw new Error(work.error || `The host did not start it (${work.state}).`)
      await openSession(work.sessionId, 'host')
    },

    async cancelWaiting() {
      const id = waiting.value
      waiting.value = ''
      busy.value = false
      try {
        await hosts.cancel(id)
      } catch {
        // Local waiting has already ended. The host can still report completed work in the session list.
      }
    },

    async sendFirst(id: string, message: string, attachments: OutgoingAttachment[]) {
      await openSession(id, 'local')
      try {
        await store.send(id, message, attachments)
      } catch (cause) {
        // The creation screen is gone. Return the prompt to the new session's composer.
        store.drafts[id] = message
        const reason = cause instanceof Error ? cause.message : String(cause)
        toast.add({ title: tt('Could not send the first message'), description: reason + (attachments.length ? ' Attach the files again.' : ''), color: 'error' })
      }
    }
  }

  return { busy, error, worktreeFailed, waiting, waitingWork, ...methods, openRemote: (id: string) => openSession(id, 'remote') }
}
