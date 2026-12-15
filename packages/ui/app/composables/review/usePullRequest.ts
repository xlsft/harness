import { computed, ref, watch, type Ref } from 'vue'
import { errorText } from '~/lib/error'
import { useVcsStore } from '~/stores/vcs.store'
import { openExternal } from '~~/modules/platform/desktop'

/**
 * Edit the client's branch proposal and submit only the fields the author controls.
 * @param sessionId Session whose branch will be proposed.
 * @param open The dialog model, closed on successful creation.
 * @returns Branch metadata, editable fields, progress, validation and the create action.
 */
export function usePullRequest(sessionId: () => string, open: Ref<boolean>) {
  const store = useVcsStore()
  const toast = useToast()
  const draft = ref<Awaited<ReturnType<typeof store.draftPullRequest>>>()
  const form = ref<Parameters<typeof store.createPullRequest>[1]>({
    title: '', body: '', baseBranch: '', draft: false, monitor: false
  })
  const state = ref<{ loading?: boolean, creating?: boolean, error?: string }>({})

  async function load() {
    state.value = { loading: true, creating: state.value.creating }
    draft.value = undefined
    try {
      const branch = await store.draftPullRequest(sessionId())
      draft.value = branch
      const { title, body, baseBranch } = branch
      form.value = { ...form.value, title, body, baseBranch }
    } catch (cause) {
      state.value.error = errorText(cause)
    } finally {
      state.value.loading = false
    }
  }

  async function create() {
    if (!canCreate.value) return
    state.value.creating = true
    state.value.error = undefined
    try {
      const pr = await store.createPullRequest(sessionId(), { ...form.value })
      open.value = false
      toast.add({
        title: pr.existed ? tt('PR {0} was already open', [pr.number]) : tt('Opened PR {0}', [pr.number]),
        description: pr.title,
        actions: [{ label: tt('Open'), onClick: () => void openExternal(pr.url) }]
      })
    } catch (cause) {
      state.value.error = errorText(cause)
    } finally {
      state.value.creating = false
    }
  }

  const canCreate = computed<boolean>(() => !!draft.value?.provider && !!form.value.title.trim() && !state.value.creating)
  watch(open, (visible) => {
    if (visible) void load()
  })
  return { draft, form, state, canCreate, create }
}
