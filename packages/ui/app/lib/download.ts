// Saving a file the user downloads. On the desktop it goes through the native save dialog first: cancelling
// saves nothing, and after a save the toast offers to reveal the file (Finder / Explorer). In the browser it
// stays the usual download. The bytes load only after the user confirmed the dialog.
import { isDesktop, revealInFolder, saveFileDialog, writeDownload } from '~~/modules/platform/desktop'
import { tt } from '~~/modules/locales/runtime'

// One save per file name at a time: a second click while the dialog or the write is open does nothing.
const inFlight = new Set<string>()

interface SaveToast {
  add: (toast: { title: string, description?: string, actions?: { label: string, onClick: () => void }[] }) => void
}

function revealLabel(): string {
  if (/Windows/.test(navigator.userAgent)) return tt('Show in Explorer')
  if (/Mac/.test(navigator.userAgent)) return tt('Show in Finder')
  return tt('Show in Folder')
}

/** Saves bytes under the suggested name; false when cancelled or another save of it is still running. */
export async function saveFile(name: string, load: () => Promise<Uint8Array<ArrayBuffer>>, toast: SaveToast): Promise<boolean> {
  if (inFlight.has(name)) return false
  inFlight.add(name)
  try {
    if (isDesktop()) {
      const path = await saveFileDialog(name)
      if (!path) return false
      const bytes = await load()
      await writeDownload(path, bytes)
      toast.add({ title: tt('Saved'), description: path, actions: [{ label: revealLabel(), onClick: () => revealInFolder(path) }] })
      return true
    }
    const bytes = await load()
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }))
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    return true
  } finally {
    inFlight.delete(name)
  }
}
