import { computed, shallowRef, watch } from 'vue'
import { createSentFileBlob } from './useSentFiles'
import { errorText } from '~/lib/error'
import { createFilePreview } from '~/lib/files/preview'
import type { SessionState } from '~/lib/session/types'
import type { SentFile } from '~/lib/session/userTools'
import { visualDocument } from '~/lib/visual'
import { newUuid } from '~~/modules/platform/identity'
import { tt } from '~~/modules/locales/runtime'

type Preview = {
  changed: boolean
  url?: string
  text?: string
  srcdoc?: string
}

/**
 * @param session Current owner of the sent-file panel.
 * @returns Selected file, render-ready preview and download action for this session.
 */
export function useSentFilePreview(session: () => SessionState) {
  const { open, load, download } = useSentFiles()
  const toast = useToast()
  const sessionId = computed<string>(() => session().meta.id)
  const file = computed<SentFile | undefined>(() => open.value[sessionId.value])
  const content = shallowRef<Preview>()
  const failed = shallowRef<string>()

  watch([sessionId, file], async ([id, selected], _, cleanup) => {
    content.value = undefined
    failed.value = undefined
    if (!selected) return

    const preview = createFilePreview(cleanup)
    const current = () => preview.active && id === sessionId.value && selected === file.value
    try {
      const { bytes, changed } = await load(id, selected)
      if (!current()) return
      switch (selected.kind) {
        case 'image':
        case 'svg':
        case 'pdf':
          content.value = { changed, url: preview.url(createSentFileBlob(selected, bytes)) }
          break
        case 'html': {
          const html = new TextDecoder().decode(bytes)
          content.value = { changed, srcdoc: html ? visualDocument(html, newUuid()) : '' }
          break
        }
        case 'markdown':
          content.value = { changed, text: new TextDecoder().decode(bytes) }
          break
        default:
          content.value = { changed }
      }
    } catch (cause) {
      if (!current()) return
      const { remote, deviceName } = session().meta
      failed.value = remote && !selected.stored && !selected.data
        ? tt('No copy was sent to this device. Open the file on {0}.', [deviceName || tt('the machine running this session')])
        : errorText(cause)
    }
  }, { immediate: true })

  async function save() {
    if (!file.value) return
    try {
      await download(sessionId.value, file.value)
    } catch {
      toast.add({ title: tt('Could not download the file'), color: 'error' })
    }
  }

  return { file, content, failed, save }
}
