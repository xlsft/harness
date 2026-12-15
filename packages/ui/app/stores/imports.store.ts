import { defineStore } from 'pinia'
import { useSessionClient } from '~/lib/session/client'
import type { ClaudeImportApi } from '~/lib/import/claudeCode'
import type { ImportSourcesApi } from '~/lib/import/sources'
import type { ProjectImportApi } from '~/lib/import/project'

/** Provides imports operations for the active session connection. */
export const useImportsStore = defineStore('imports', () => {
  const { client, connected } = useSessionClient()

  const methods = {
    dismiss: (...args: Parameters<ProjectImportApi['dismiss']>) => client().projectImport().dismiss(...args),
    list: (...args: Parameters<ImportSourcesApi['list']>) => client().importSources().list(...args),
    run: (...args: Parameters<ImportSourcesApi['run']>) => client().importSources().run(...args),
    runClaude: (...args: Parameters<ClaudeImportApi['run']>) => client().claudeImport().run(...args),
    runProject: (...args: Parameters<ProjectImportApi['run']>) => client().projectImport().run(...args),
    scan: (...args: Parameters<ImportSourcesApi['scan']>) => client().importSources().scan(...args),
    scanClaude: (...args: Parameters<ClaudeImportApi['scan']>) => client().claudeImport().scan(...args),
    scanProject: (...args: Parameters<ProjectImportApi['scan']>) => client().projectImport().scan(...args)
  }

  return { connected, ...methods }
})
