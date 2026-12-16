import { computed, proxyRefs, ref, shallowRef, watch } from 'vue'
import { useSubmissionLock } from '~/composables/forms/useFormSubmission'
import { useSettingsAction } from './useSettingsAction'
import { usePreferenceFields } from './usePreferenceFields'
import { errorText } from '~/lib/error'
import type { AutoMemoryProject } from '~/lib/library/types'
import { useConnectionStore } from '~/stores/connection.store'
import { useMemoryStore } from '~/stores/memory.store'
import { useSessionStore } from '~/stores/session.store'

const MEMORY_NOTE_TEMPLATE = '---\nname: \ndescription: \ntype: project\n---\n\n'

/** @returns The account switch and a project-scoped editor for this connection's memory files. */
export function useMemorySettings() {
  const memory = useMemoryStore()
  const session = useSessionStore()
  const connection = useConnectionStore()
  const preference = usePreferenceFields({ autoMemoryEnabled: true })
  const writes = new Map<string, ReturnType<typeof useSubmissionLock>>()
  const projects = shallowRef<AutoMemoryProject[]>()
  const failure = ref<string>()
  const key = ref<string>('')
  const editor = shallowRef<ReturnType<typeof createEditor>>()
  const project = computed(() => projects.value?.find(item => item.projectKey === key.value))
  const options = computed(() => projects.value?.map(({ projectKey, files }) => ({
    value: projectKey, label: projectKey, hint: `${files.length} ${files.length === 1 ? 'note' : 'notes'}`
  })) ?? [])

  function select(value: string) {
    key.value = value
    editor.value = undefined
  }

  watch([() => connection.version, preference.loaded], async ([version, ready]) => {
    writes.clear()
    select('')
    projects.value = undefined
    failure.value = undefined
    if (!version || !ready) return
    const meta = session.current?.meta
    const folder = meta && !meta.remote && !meta.noFolder ? meta.cwd : ''
    try {
      const list = await memory.listMemory(folder)
      if (!list || connection.version !== version) return
      projects.value = list
      select(list.find(item => item.current)?.projectKey ?? list[0]?.projectKey ?? '')
    } catch (cause) {
      if (connection.version === version) failure.value = errorText(cause)
    }
  })

  function createEditor(projectKey: string, file?: AutoMemoryProject['files'][number]) {
    const version = connection.version
    const draft = ref({ name: file?.name ?? '', content: file?.content ?? MEMORY_NOTE_TEMPLATE })
    const confirming = ref<boolean>(false)
    // Each response replaces an entire project, even when two editors target different files.
    const lock = writes.get(projectKey) ?? useSubmissionLock()
    writes.set(projectKey, lock)
    const { run, error } = useSettingsAction()

    async function commit(action: 'save' | 'delete'): Promise<void> {
      const { name, content } = draft.value
      const updated = action === 'save'
        ? await memory.saveMemory(projectKey, name, content)
        : await memory.deleteMemory(projectKey, name)
      if (!updated || connection.version !== version) return
      // The project index comes from the client. Only the initial list knows the current folder.
      projects.value = projects.value?.map(item => item.projectKey === updated.projectKey ? { ...updated, current: item.current } : item)
      if (editor.value?.draft === draft.value && name === draft.value.name && content === draft.value.content) editor.value = undefined
    }

    function submit(action: 'save' | 'delete') {
      if (connection.version !== version || lock.pending.value) return
      if (action === 'delete') {
        if (!file) return
        if (!confirming.value) {
          confirming.value = true
          return
        }
      }
      return lock.run(() => run(() => commit(action)))
    }

    return proxyRefs({ draft, isNew: !file, confirming, pending: lock.pending, error, submit })
  }

  function edit(file?: AutoMemoryProject['files'][number]) {
    if (project.value) editor.value = createEditor(project.value.projectKey, file)
  }

  return {
    preference: proxyRefs(preference), failure, key, project, options, editor, select, edit,
    empty: computed<boolean>(() => projects.value?.length === 0)
  }
}
