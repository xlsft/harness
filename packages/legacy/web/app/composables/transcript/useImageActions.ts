import { saveFile } from '~/lib/download'
import { sniffImageType } from '~/lib/session/attachments'

const IMAGE_EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp'
}

/** @returns Clipboard and file actions for images displayed in a conversation. */
export function useImageActions() {
  const toast = useToast()
  const methods = {
    async read(source: string, png = false) {
      const response = await fetch(source)
      if (!response.ok) throw new Error('Image unavailable')
      const blob = await response.blob()
      const type = sniffImageType(new Uint8Array(await blob.slice(0, 12).arrayBuffer()))
      if (type && (!png || type === 'image/png')) return blob.slice(0, blob.size, type)
      return methods.encode(blob)
    },
    async encode(blob: Blob): Promise<Blob> {
      const bitmap = await createImageBitmap(blob)
      try {
        const canvas = document.createElement('canvas')
        canvas.width = bitmap.width
        canvas.height = bitmap.height
        const context = canvas.getContext('2d')
        if (!context) throw new Error('Canvas unavailable')
        context.drawImage(bitmap, 0, 0)
        return await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(result => result ? resolve(result) : reject(new Error('PNG unavailable')), 'image/png')
        })
      } finally {
        bitmap.close()
      }
    },
    resolveName(name: string, type: string) {
      const stem = name.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 64)
      return `${stem || 'image'}.${IMAGE_EXTENSIONS[type]}`
    },
    async copyImage(source: string) {
      try {
        // WebKit requires write to start within the gesture, before fetching the image.
        if (!navigator.clipboard?.write || !globalThis.ClipboardItem) throw new Error('Clipboard unavailable')
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': methods.read(source, true) })])
        toast.add({ title: tt('Copied') })
      } catch {
        toast.add({ title: tt('Could not copy the image'), color: 'error' })
      }
    },
    async file(source: string, name: string) {
      const blob = await methods.read(source)
      return new File([blob], methods.resolveName(name, blob.type), { type: blob.type })
    },
    async save(source: string, name: string) {
      try {
        const blob = await methods.read(source)
        await saveFile(methods.resolveName(name, blob.type), async () => new Uint8Array(await blob.arrayBuffer()), toast)
      } catch {
        toast.add({ title: tt('Could not save the image'), color: 'error' })
      }
    }
  }
  return { copy: methods.copyImage, save: methods.save, file: methods.file }
}
