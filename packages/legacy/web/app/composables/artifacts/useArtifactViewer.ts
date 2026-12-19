import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { useSubmissionLock } from '~/composables/forms/useFormSubmission'
import { saveFile } from '~/lib/download'
import { createFilePreview } from '~/lib/files/preview'
import { ArtifactKind, ArtifactVisibility, errorText, type Artifact, type ArtifactVersion } from '~/lib/library/types'
import { useConnectionStore } from '~/stores/connection.store'
import { tt } from '~~/modules/locales/runtime'
import { useLibraryStore } from '~/stores/library.store'

/**
 * @param id Artifact selected in the catalog or a session pane.
 * @param changed Refresh the owning list after an accepted edit.
 * @param deleted Clear the selection after a confirmed deletion.
 * @param catalog Use existing list metadata for card commands without fetching the body.
 * @returns Artifact metadata, a version-scoped preview and editing commands.
 */
export function useArtifactViewer(id: () => string, changed: () => void, deleted: () => void, catalog?: () => Artifact) {
  const connection = useConnectionStore()
  const library = useLibraryStore()
  const toast = useToast()
  const artifact = shallowRef<Artifact>()
  const versions = shallowRef<ArtifactVersion[]>([])
  const version = ref<number>(0)
  const text = ref<string>('')
  const url = ref<string>('')
  const error = ref<string>('')
  const draft = ref<{ title: string }>()
  const confirming = ref<boolean>(false)
  const select = () => ({ key: id(), source: connection.version, writes: useSubmissionLock() })
  const selection = shallowRef(select())
  const saving = computed<boolean>(() => selection.value.writes.pending.value)
  let disposed = false

  onScopeDispose(() => {
    disposed = true
  })

  watch([id, () => connection.version], () => {
    selection.value = select()
    artifact.value = undefined
    versions.value = []
    version.value = 0
    draft.value = undefined
    confirming.value = false
  }, { flush: 'sync' })

  async function address(key: string, number: number) {
    const href = await library.artifactUrl(key, { version: number })
    if (!href) throw new Error('Artifacts live on the server, and this client is not connected to one.')
    return href
  }

  watch([selection, version, () => catalog?.()], async ([owner, number, item], _, cleanup) => {
    if (item) {
      artifact.value = item
      return
    }
    error.value = ''
    text.value = ''
    url.value = ''
    const { key, source } = owner
    if (!source) return
    const previous = artifact.value
    const preview = createFilePreview(cleanup)
    const current = () => preview.active && owner === selection.value && number === version.value
    try {
      const result = await library.getArtifact({ id: key, version: number })
      if (!current()) return
      // A rename or visibility change can finish while an older version is loading.
      if (artifact.value === previous) artifact.value = result.artifact
      versions.value = result.versions
      text.value = result.text
      const kind = result.artifact?.kind
      if (kind !== ArtifactKind.PAGE && kind !== ArtifactKind.IMAGE && kind !== ArtifactKind.PDF) return
      const href = await address(key, number)
      if (!current()) return
      if (kind !== ArtifactKind.PDF) {
        url.value = href
        return
      }
      const bytes = await library.readFile(href)
      if (current()) url.value = preview.url(new Blob([bytes], { type: 'application/pdf' }))
    } catch (cause) {
      if (current()) error.value = errorText(cause)
    }
  }, { immediate: true })

  function change(action: () => Promise<Artifact | undefined>) {
    const owner = selection.value
    const title = artifact.value?.title || owner.key
    return owner.writes.run(async () => {
      error.value = ''
      try {
        const updated = await action()
        if (owner.source !== connection.version) return
        if (disposed || owner !== selection.value) {
          toast.add({ title, description: updated ? tt('Saved') : tt('Deleted'), color: 'success' })
          return
        }
        if (!updated) return deleted()
        artifact.value = updated
        changed()
      } catch (cause) {
        if (owner.source !== connection.version) return
        if (!disposed && owner === selection.value) error.value = errorText(cause)
        else toast.add({ title, description: errorText(cause), color: 'error' })
      }
    })
  }

  const actions = {
    startRename() {
      draft.value = { title: artifact.value?.title ?? '' }
    },
    saveTitle() {
      const editor = draft.value
      if (!editor) return
      return change(async () => {
        const title = editor.title
        const updated = await library.renameArtifact(id(), title)
        if (draft.value === editor && editor.title === title) draft.value = undefined
        return updated
      })
    },
    setAccess(visibility: ArtifactVisibility, indexable = artifact.value?.indexable ?? false) {
      return change(() => library.setArtifactAccess(id(), visibility, indexable))
    },
    remove() {
      if (!confirming.value) {
        error.value = ''
        confirming.value = true
        return
      }
      return change(async () => {
        await library.deleteArtifact({ id: id() })
        return undefined
      })
    },
    async download() {
      const owner = selection.value
      const { key, source } = owner
      const number = version.value
      const name = artifact.value?.current?.ref?.name || artifact.value?.title || 'artifact'
      error.value = ''
      try {
        await saveFile(name, async () => {
          // The native save dialog may outlive this selection or even the connection.
          if (source !== connection.version) throw new Error('Not connected')
          const href = await address(key, number)
          if (source !== connection.version) throw new Error('Not connected')
          return new Uint8Array(await library.readFile(href))
        }, toast)
      } catch (cause) {
        if (!disposed && owner === selection.value) error.value = errorText(cause)
      }
    }
  }

  const access = computed({
    get: () => String(artifact.value?.visibility ?? ArtifactVisibility.PRIVATE),
    set: value => actions.setAccess(Number(value) as ArtifactVisibility)
  })
  const shownVersion = computed({
    get: () => String(version.value || artifact.value?.current?.number || ''),
    set: (value) => {
      version.value = Number(value) === artifact.value?.current?.number ? 0 : Number(value)
    }
  })

  return { artifact, versions, text, url, error, draft, confirming, saving, shownVersion, access, actions }
}
