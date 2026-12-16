import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue'
import { useSubmissionLock } from '~/composables/forms/useFormSubmission'
import { errorText, type Scope } from '~/lib/library/types'
import { useConnectionStore } from '~/stores/connection.store'
import { useLibraryStore } from '~/stores/library.store'
import { tt } from '~~/modules/locales/runtime'

/**
 * @param error Inline notice for the current document and its draft.
 * @param refresh Reload sources, the visible directory and active search after a mutation.
 * @returns The selected document, file importer and guarded editor actions.
 */
export function useKnowledgeEditor(error: Ref<string>, refresh: () => Promise<void>) {
  const library = useLibraryStore()
  const connection = useConnectionStore()
  const writes = shallowRef(useSubmissionLock())
  const saving = computed<boolean>(() => writes.value.pending.value)
  const editing = ref<{ id: string, title: string, content: string, scope: Scope, sourceName: string, editable: boolean, url: string, sourceLabel: string }>()
  const confirming = ref<boolean>(false)
  let active = true
  let selection = 0
  let fileRequest = 0

  function close() {
    selection++
    error.value = ''
    editing.value = undefined
    confirming.value = false
  }

  function create(scope: Scope) {
    close()
    editing.value = { id: '', title: '', content: '', scope, sourceName: '', editable: true, url: '', sourceLabel: '' }
  }

  async function openDocument(id: string) {
    const request = ++selection
    error.value = ''
    confirming.value = false
    try {
      const { document, content } = await library.readKnowledge({ documentId: id })
      if (request !== selection || !document) return
      const { title, scope, sourceName, editable, url, source } = document
      editing.value = { id, title, content, scope, sourceName, editable, url, sourceLabel: source?.name ?? '' }
    } catch (cause) {
      if (request === selection) error.value = errorText(cause)
    }
  }

  async function importFile(file: File) {
    const draft = editing.value
    if (!draft || draft.id) return
    const request = ++fileRequest
    try {
      const buffer = await file.arrayBuffer()
      if (draft !== editing.value || request !== fileRequest) return
      draft.content = new TextDecoder('utf-8', { fatal: true }).decode(buffer)
      draft.sourceName = file.name
      if (!draft.title) draft.title = file.name.replace(/\.[^.]+$/, '')
      error.value = ''
    } catch (cause) {
      if (draft !== editing.value || request !== fileRequest) return
      error.value = cause instanceof TypeError
        ? tt('{0} is not a text file. Knowledge takes text and Markdown.', [file.name])
        : errorText(cause)
    }
  }

  function commit(action: 'save' | 'delete') {
    const draft = editing.value
    const remove = action === 'delete'
    if (!draft?.editable || !connection.version || (remove && !draft.id)) return
    if (remove && !confirming.value) {
      confirming.value = true
      return
    }
    const request = selection
    const version = connection.version
    return writes.value.run(async () => {
      const { id, title, content, scope, sourceName } = draft
      try {
        if (remove) await library.deleteKnowledgeDocument({ id })
        else if (id) await library.updateDocument(id, { title, content })
        else await library.createDocument({ scope, title, content, sourceName })
      } catch (cause) {
        if (request === selection) error.value = errorText(cause)
        return
      }
      if (!active || version !== connection.version) return
      if (request === selection && draft === editing.value) {
        close()
      }
      await refresh()
    })
  }

  watch(() => connection.version, () => {
    writes.value = useSubmissionLock()
    close()
  }, { flush: 'sync' })
  onScopeDispose(() => {
    active = false
    close()
  })
  return { editing, saving, confirming, close, create, openDocument, importFile, save: () => commit('save'), remove: () => commit('delete') }
}
