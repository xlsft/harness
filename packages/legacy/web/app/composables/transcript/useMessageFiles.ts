import { onScopeDispose, ref, watch } from 'vue'
import { readAttachment } from '~/lib/session/attachments'
import { errorText } from '~/lib/error'
import { downloadBlob } from '~~/modules/platform/download'
import type { Attachment } from '~/lib/session/types'

/**
 * @param files Attachments of the current transcript message.
 * @returns Preview state and file actions scoped to this message.
 */
export function useMessageFiles(files: () => Attachment[]) {
  const state = ref<{ pending?: Attachment, file?: File, url?: string, text?: string, error?: string }>({})
  const methods = {
    save() {
      const file = state.value.file
      if (file) downloadBlob(file.name, file)
    },
    close() {
      if (state.value.url) URL.revokeObjectURL(state.value.url)
      state.value = {}
    },
    async open(attachment: Attachment) {
      if (state.value.pending) return
      methods.close()
      const request = state.value
      request.pending = attachment
      try {
        const bytes = await readAttachment(attachment)
        if (request !== state.value) return
        const file = new File([bytes], attachment.name, { type: attachment.mediaType })
        if (file.type === 'application/pdf' && navigator.pdfViewerEnabled) request.url = URL.createObjectURL(file)
        else if (file.type.startsWith('text/')) request.text = new TextDecoder().decode(bytes)
        else return downloadBlob(file.name, file)
        request.file = file
      } catch (cause) {
        request.error = errorText(cause)
      } finally {
        request.pending = undefined
      }
    }
  }
  watch(files, methods.close)
  onScopeDispose(methods.close)

  return { state, methods }
}
