/**
 * @param cleanup Cleanup registrar of the watcher reading the file.
 * @returns The current read's lifetime and a URL factory for its local preview.
 */
export function createFilePreview(cleanup: (release: () => void) => void) {
  let active = true
  cleanup(() => {
    active = false
  })
  return {
    get active() {
      return active
    },
    url(blob: Blob) {
      if (!active) return ''
      const url = URL.createObjectURL(blob)
      cleanup(() => URL.revokeObjectURL(url))
      return url
    }
  }
}
