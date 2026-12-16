const DOWNLOAD_RELEASE_MS = 1000

/**
 * @param name Suggested filename.
 * @param blob Download payload with its original media type.
 */
export function downloadBlob(name: string, blob: Blob) {
  const link = document.createElement('a')
  const url = URL.createObjectURL(blob)
  try {
    link.href = url
    link.download = name
    link.click()
  } finally {
    // The browser can consume the URL after the click handler has returned.
    setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_RELEASE_MS)
  }
}

/**
 * @param name Suggested report filename.
 * @param csv UTF-8 report bytes returned by the server.
 */
export function downloadCsv(name: string, csv: Uint8Array) {
  downloadBlob(name, new Blob([csv as BlobPart], { type: 'text/csv;charset=utf-8' }))
}
