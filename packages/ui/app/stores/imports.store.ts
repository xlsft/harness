import { defineStore } from 'pinia'
import { computed } from 'vue'
import { useSessionStore } from './session.store'
import type { ClaudeImportApi } from '~/lib/import/claudeCode'
import type { ImportSourcesApi } from '~/lib/import/sources'
import type { ProjectImportApi } from '~/lib/import/project'

/** Provides imports operations for the active session connection. */
export const useImportsStore = defineStore('imports', () => {
  const session = useSessionStore()
  const connected = computed<boolean>(() => !!session.transport)

  function client() {
    if (!session.transport) throw new Error('Not connected')
    return session.transport
  }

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
