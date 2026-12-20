import { onScopeDispose, ref, watch } from 'vue'
import { errorText } from '~/lib/error'
import { useConnectionStore } from '~/stores/connection.store'
import { readAttachments, type OutgoingAttachment } from '~/lib/session/attachments'
import { useSessionStore } from '~/stores/session.store'
import { tt } from '~~/modules/locales/runtime'

/**
 * Hand a new session from its creation form to the transcript.
 * @returns Submission state, the completion paths for each destination.
 */
export function useSessionLaunch() {
  const store = useSessionStore()
  const route = useRoute()
  const router = useRouter()
  const toast = useToast()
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
    busy.value = false
  }

  watch(() => connection.version, stopWaiting, { flush: 'sync' })
  onScopeDispose(() => lifetime.abort())

  async function openSession(id: string) {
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

    async sendFirst(id: string, message: string, attachments: OutgoingAttachment[]) {
      // Navigation may unmount the form, but only its original connection owns this session ID.
      const version = connection.version
      await openSession(id)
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

  return { busy, error, resume, worktreeFailed, ...methods }
}
