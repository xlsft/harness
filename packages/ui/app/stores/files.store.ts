import { defineStore } from 'pinia'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'
import type { DiffBaseChoice } from '~/lib/files/sessionDiff'

/** Reads session files, attachments and repository changes for the active workspace. */
export const useFilesStore = defineStore('files', () => {
  const { session, client } = useSessionClient()
  const methods = {
    ...bindOperations(() => client().files(), ['list', 'read', 'search']),
    roots(id: string) {
      const source = client()
      return session.whenOpen(id, () => source.files().roots(id))
    },
    gitStatus: (id: string, path: string) => client().files().gitStatus(id, path),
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
