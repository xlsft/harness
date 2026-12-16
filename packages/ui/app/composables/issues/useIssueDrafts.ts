import { onScopeDispose, proxyRefs, ref } from 'vue'
import { useSubmissionLock } from '~/composables/forms/useFormSubmission'
import { useIssuesStore } from '~/stores/issues.store'

/**
 * Share inline issue submissions across board creation, comments and relations.
 * @param act Run a submission through the owning view's error handling.
 * @returns A draft factory that locks each input through its refresh and preserves subsequent edits.
 */
export function useIssueDrafts(act: (action: () => Promise<unknown>) => Promise<void>) {
  const issues = useIssuesStore()
  let mounted = true
  onScopeDispose(() => {
    mounted = false
  })

  function createDraft<T>(save: (name: string, raw: string) => Promise<T> | undefined, refresh: (result: T) => Promise<void> | undefined) {
    const text = ref<string>('')
    const { pending, run } = useSubmissionLock()

    function submit() {
      return run(() => act(async () => {
        const draft = text.value
        const name = draft.trim()
        if (!name) return
        const connection = issues.connection
        const request = save(name, draft)
        if (!request) return
        const result = await request
        if (!mounted || connection !== issues.connection) return
        if (text.value === draft) text.value = ''
        await refresh(result)
      }))
    }

    return proxyRefs({ text, pending, submit })
  }

  return createDraft
}
