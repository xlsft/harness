import { defineStore } from 'pinia'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'
import type { ClaudeImportApi } from '~/lib/import/claudeCode'
import type { ProjectImportApi } from '~/lib/import/project'

/** Provides imports operations for the active session connection. */
export const useImportsStore = defineStore('imports', () => {
  const { client, connected } = useSessionClient()

  const methods = {
    ...bindOperations(() => client().importSources(), ['list', 'run', 'scan']),
    dismiss: (...args: Parameters<ProjectImportApi['dismiss']>) => client().projectImport().dismiss(...args),
    runClaude: (...args: Parameters<ClaudeImportApi['run']>) => client().claudeImport().run(...args),
    runProject: (...args: Parameters<ProjectImportApi['run']>) => client().projectImport().run(...args),
    scanClaude: (...args: Parameters<ClaudeImportApi['scan']>) => client().claudeImport().scan(...args),
    scanProject: (...args: Parameters<ProjectImportApi['scan']>) => client().projectImport().scan(...args)
  }

  return { connected, ...methods }
})
