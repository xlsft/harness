import { onScopeDispose, ref, watch, type Ref } from 'vue'
import { errorText } from '~/lib/error'
import { waitForPoll } from '~/lib/poll'
import { useConnectionStore } from '~/stores/connection.store'
import { repositoryKeyOf, type HostWorkView, type StartWork } from '~/lib/hosts/types'
import { readAttachments, type OutgoingAttachment } from '~/lib/session/attachments'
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
  const waitingWork = ref<HostWorkView | null>(null)
  const busy = ref<boolean>(false)
  const error = ref<string>('')
  const worktreeFailed = ref<boolean>(false)

  const connection = useConnectionStore()
  let lifetime = new AbortController()
  const resume = ref<() => Promise<void>>()

  function stopWaiting() {
    resume.value = undefined
    error.value = ''
    worktreeFailed.value = false
    lifetime.abort()
    lifetime = new AbortController()
    waitingWork.value = null
    busy.value = false
  }

  watch(() => connection.version, stopWaiting, { flush: 'sync' })
  onScopeDispose(() => lifetime.abort())

  async function openSession(id: string, source: 'local' | 'host' | 'remote' | 'ready') {
    const { signal } = lifetime
    if (source === 'host') await store.refreshList()
    if (source === 'remote') {
      try {
        await store.refreshList()
      } catch {
        // The machine already returned an ID. A subsequent session poll can populate the sidebar.
      }
    }
    // Local creation can itself replace the empty session screen before the first send.
    if (source !== 'local' && signal.aborted) return
    const { new: _new, cwd: _cwd, fork: _fork, draft: _draft, ...query } = route.query
    delete query.issue
    await router.replace({ query: { ...query, session: id } })
  }

  const methods = {
    async submit(start: (signal: AbortSignal) => Promise<void>) {
      if (busy.value) return
      const { signal } = lifetime
      busy.value = true
      error.value = ''
      worktreeFailed.value = false
      try {
        if (resume.value) await resume.value()
        else await start(signal)
      } catch (cause) {
        if (signal.aborted) return
        error.value = errorText(cause)
      } finally {
        if (!signal.aborted) busy.value = false
      }
    },

    async startLocal(
      request: Parameters<typeof store.createSession>[0],
      message: string,
      files: Parameters<typeof readAttachments>[0],
      accepted: (id: string) => void
    ) {
      const { signal } = lifetime
      const version = connection.version
      // Read before creating so an unreadable attachment leaves no empty session.
      const attachments = await readAttachments(files)
      if (signal.aborted) return
      function reportPreviousConnection() {
        toast.add({
          title: tt('Check the previous server for a new chat before trying again.'),
          description: tt('The first message was not sent.'),
          color: 'warning'
        })
      }
      let id: string
      try {
        id = await store.createSession(request)
      } catch (cause) {
        if (version !== connection.version) return reportPreviousConnection()
        if (!signal.aborted) worktreeFailed.value = !!request.worktree
        throw cause
      }
      // Creation may unmount the form. Only a connection change invalidates the returned ID.
      if (version !== connection.version) return reportPreviousConnection()
      accepted(id)
      resume.value = async () => {
        await methods.sendFirst(id, message, attachments)
        if (version === connection.version) resume.value = undefined
      }
      await resume.value()
    },

    async startHosted(
      input: Omit<StartWork, 'idempotencyKey'>,
      files: Parameters<typeof readAttachments>[0] = [],
      accepted?: (id: string) => void
    ) {
      const { signal } = lifetime
      const repositoryKey = repositoryKeyOf(input.repositoryKey)
      if (!repositoryKey) throw new Error('Name the repository, as host/owner/name.')
      const attachments = files.length ? await readAttachments(files) : []
      if (signal.aborted) return
      const prompt = attachments.length ? '' : input.prompt
      const uuid = crypto.randomUUID()
      let work = await hosts.start({ ...input, prompt, repositoryKey, baseRef: input.baseRef.trim(), idempotencyKey: uuid })
      if (signal.aborted) return
      if (!attachments.length && text.value.trim() === input.prompt) text.value = ''
      waitingWork.value = work
      let sent = !attachments.length
      let acknowledged = false
      resume.value = async () => {
        while (!work.sessionId && (work.state === 'queued' || work.state === 'preparing')) {
          await waitForPoll(signal, HOST_POLL_MS)
          if (signal.aborted) return
          work = await hosts.get(work.id)
          if (signal.aborted) return
          waitingWork.value = work
        }
        waitingWork.value = null
        if (!work.sessionId) {
          resume.value = undefined
          throw new Error(work.error || `The host did not start it (${work.state}).`)
        }
        const id = work.sessionId
        if (!sent) {
          await store.refreshList()
          if (signal.aborted) return
          await store.send(id, input.prompt, attachments, uuid)
          if (signal.aborted) return
          sent = true
        }
        if (!acknowledged) {
          acknowledged = true
          accepted?.(id)
        }
        await openSession(id, attachments.length ? 'ready' : 'host')
        if (!signal.aborted) resume.value = undefined
      }
      await resume.value()
    },

    async cancelWaiting() {
      const id = waitingWork.value?.id
      if (!id) return
      stopWaiting()
      try {
        await hosts.cancel(id)
      } catch {
        // Local waiting has already ended. The host can still report completed work in the session list.
      }
    },

    async sendFirst(id: string, message: string, attachments: OutgoingAttachment[]) {
      // Navigation may unmount the form, but only its original connection owns this session ID.
      const version = connection.version
      await openSession(id, 'local')
      if (connection.version !== version) return
      try {
        await store.send(id, message, attachments)
      } catch (cause) {
        if (connection.version !== version) return
        // The creation screen is gone. Return the prompt to the new session's composer.
        store.drafts[id] = message
        const reason = cause instanceof Error ? cause.message : String(cause)
        toast.add({ title: tt('Could not send the first message'), description: reason + (attachments.length ? ' Attach the files again.' : ''), color: 'error' })
      }
    }
  }

  return { busy, error, resume, worktreeFailed, waitingWork, ...methods, openRemote: (id: string) => openSession(id, 'remote') }
}
