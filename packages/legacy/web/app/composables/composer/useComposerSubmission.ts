import { onScopeDispose, ref, watch, type Ref } from 'vue'
import { useConnectionStore } from '~/stores/connection.store'
import { errorText } from '~/lib/error'
import { readAttachments } from '~/lib/session/attachments'
import { composerRoute, type ComposerFile, type ComposerMode, type ComposerRoute } from '~/utils/composer'

type Submission = { route: ComposerRoute, attachments?: ComposerFile[] }

/**
 * Route session drafts and retain the exact failed operation independently of the next draft.
 * @param id Session that owns the input.
 * @param input Editable fields shared with the composer box.
 * @param blocked Whether the session or its model disallows submission.
 * @param initialError Error displayed by a preview.
 * @returns The memory destination, error notice and submit and retry commands.
 */
export function useComposerSubmission(
  id: Readonly<Ref<string>>,
  input: { text: Ref<string>, mode: Ref<ComposerMode>, files: Ref<ComposerFile[]> },
  blocked: () => boolean,
  initialError = ''
) {
  const store = useSessionStore()
  const connection = useConnectionStore()
  const { text, mode, files } = input
  const memoryTarget = ref<string>('AGENTS.md')
  const error = ref<string>(initialError)
  const failures: { submission: Submission, message: string, restoredAt?: number }[] = []
  let retrying = false
  let disposed = false

  function showFailure() {
    const first = failures[0]
    if (!first) {
      error.value = ''
      return
    }
    const { route, attachments } = first.submission
    const label = route.kind === 'shell' ? route.command : route.text || attachments?.[0]?.name || ''
    error.value = [first.message, label.slice(0, 64), failures.length > 1 ? '(+' + (failures.length - 1) + ')' : ''].filter(Boolean).join(' · ')
  }
  let revision = 0
  let lifetime = 0

  function reset() {
    lifetime++
    failures.length = 0
    retrying = false
    error.value = ''
  }
  watch([id, () => connection.version], reset, { flush: 'sync' })
  onScopeDispose(() => {
    disposed = true
    reset()
  })
  watch([text, mode, files], () => {
    revision++
  }, { flush: 'sync' })

  async function deliver(submission: Submission, consume: boolean) {
    const { route, attachments } = submission
    const sessionId = id.value
    const version = connection.version
    const current = lifetime
    const server = store.account?.server
    const email = store.userEmail
    if (consume) {
      const index = failures.findIndex(item => item.restoredAt === revision)
      if (index >= 0) failures.splice(index, 1)
    }
    showFailure()
    if (consume) {
      text.value = ''
      mode.value = 'normal'
      if (attachments) files.value = []
    }
    const clearedAt = revision
    try {
      if (route.kind === 'shell') {
        await store.runShell(sessionId, route.command)
      } else {
        const content = await readAttachments(attachments ?? [])
        // Navigation can unmount the composer while the original session is still connected.
        if (version !== connection.version) {
          if (disposed || sessionId !== id.value || !server || server !== store.account?.server || !email || email !== store.userEmail) return
          if (revision === clearedAt && consume) {
            text.value = route.text
            files.value = attachments ?? []
          } else {
            failures.push({ submission, message: errorText(new Error('Not connected')) })
            showFailure()
          }
          return
        }
        await store.send(sessionId, route.text, content)
      }
    } catch (cause) {
      if (current !== lifetime) return
      const failed = { submission, message: errorText(cause), restoredAt: undefined as number | undefined }
      failures.push(failed)
      showFailure()
      if (!consume || revision !== clearedAt) return
      text.value = route.kind === 'shell' ? route.command : route.text
      mode.value = route.kind === 'shell' ? 'shell' : 'normal'
      if (attachments) files.value = attachments
      failed.restoredAt = revision
    }
  }

  function submit() {
    if (blocked()) return
    const attachments = mode.value === 'normal' ? files.value : undefined
    const route = composerRoute(mode.value, text.value, memoryTarget.value)
    if (route) return deliver({ route, attachments }, true)
    if (attachments?.length) return deliver({ route: { kind: 'message', text: text.value }, attachments }, true)
  }

  async function retry() {
    if (retrying || blocked()) return
    const failed = failures.shift()
    if (!failed) return
    const current = lifetime
    retrying = true
    try {
      await deliver(failed.submission, failed.restoredAt === revision)
    } finally {
      if (current === lifetime) retrying = false
    }
  }

  return { memoryTarget, error, submit, retry }
}
