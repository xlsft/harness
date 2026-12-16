import { useFilesStore } from '~/stores/files.store'
import { useConnectionStore } from '~/stores/connection.store'
// SendUserFile: opening a file in the side pane and getting its bytes. On the session's machine they come from the file
// (ReadSentFile); on another device, or when the file is gone, from the object store, or from the copy in the call's
// result when it has one (sent while the server had no store).
import { saveFile } from '~/lib/download'
import { fetchObject } from '~/lib/session/objects'
import { decodeBase64, type SentFile } from '~/lib/session/userTools'

export interface SentFileBytes {
  bytes: Uint8Array<ArrayBuffer>
  // The file differs from what was sent.
  changed: boolean
}

// The types a frame or image shows, by kind: whatever the file's name claims, it is not rendered as anything else.
const RENDER_MIME: Partial<Record<SentFile['kind'], string>> = { svg: 'image/svg+xml', pdf: 'application/pdf' }

/**
 * @param file Sent file with its declared media type and classified kind.
 * @param bytes File contents loaded for the current preview.
 * @returns A preview blob whose SVG and PDF types follow the renderer.
 */
export function createSentFileBlob(file: SentFile, bytes: Uint8Array<ArrayBuffer>): Blob {
  return new Blob([bytes], { type: RENDER_MIME[file.kind] ?? file.mime })
}

export function useSentFiles() {
  const store = useSessionStore()
  const files = useFilesStore()
  const connection = useConnectionStore()
  const { openPane } = usePanes()
  // The file open in the side pane, per session.
  const open = useState<Record<string, SentFile>>('sent-file', () => ({}))

  function view(sessionId: string, file: SentFile) {
    open.value = { ...open.value, [sessionId]: file }
    openPane('sentfile')
  }

  async function load(sessionId: string, file: SentFile): Promise<SentFileBytes> {
    let failure: unknown = new Error('The file is not available here')
    if (connection.version && !store.sessions[sessionId]?.meta.remote) {
      try {
        const r = await files.readSentFile(sessionId, file.path)
        return { bytes: r.bytes, changed: !!file.sha256 && r.sha256 !== file.sha256 }
      } catch (e) {
        failure = e
      }
    }
    if (file.data) return { bytes: decodeBase64(file.data), changed: false }
    if (file.stored) return { bytes: await fetchObject(file), changed: false }
    throw failure
  }

  const toast = useToast()
  async function download(sessionId: string, file: SentFile) {
    await saveFile(file.name, async () => (await load(sessionId, file)).bytes, toast)
  }

  return { open, view, load, download }
}
