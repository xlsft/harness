import { defineStore } from 'pinia'
import { useSessionStore } from './session.store'
import type { FilesApi } from '~/lib/files/types'
import type { DiffBaseChoice } from '~/lib/files/sessionDiff'

/** Reads session files, attachments and repository changes for the active workspace. */
export const useFilesStore = defineStore('files', () => {
  const session = useSessionStore()
  function client() {
    if (!session.transport) throw new Error('Not connected')
    return session.transport
  }
  const methods = {
    roots(id: string) {
      const source = client()
      return session.whenOpen(id, () => source.files().roots(id))
    },
    list: (...args: Parameters<FilesApi['list']>) => client().files().list(...args),
    gitStatus: (id: string, path: string) => client().files().gitStatus(id, path),
    read: (...args: Parameters<FilesApi['read']>) => client().files().read(...args),
    search: (...args: Parameters<FilesApi['search']>) => client().files().search(...args),
    readSentFile(id: string, path: string) {
      const source = client()
      return session.whenOpen(id, () => source.readSentFile(id, path))
    },
    async diff(id: string, ifNoneMatch?: string, base?: DiffBaseChoice) {
      const source = client()
      return session.whenOpen(id, () => source.sessionDiff(id, { ifNoneMatch, base }))
    },
    async listBases(id: string) {
      const source = client()
      return session.whenOpen(id, () => source.listDiffBases(id))
    },
    fileDiff: (id: string, path: string, base?: DiffBaseChoice) => client().sessionFileDiff(id, path, base)
  }
  return { ...methods }
})
