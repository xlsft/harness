import { computed, ref, shallowRef, watch } from 'vue'
import type { RecentFolder } from '~/gen/harness/agent/v1/agent_pb'
import { sessionWebUrl, type FolderInfo } from '~/lib/environment/types'
import type { SessionMeta } from '~/lib/session/types'
import { useConnectionStore } from '~/stores/connection.store'
import { useEnvironmentStore } from '~/stores/environment.store'

/**
 * Resolve optional destinations for the session details menu.
 * @param meta Current session, working directory and repository branch.
 * @returns The session URL, repository metadata and recent folder menu.
 */
export function useSessionDestinations(meta: () => Pick<SessionMeta, 'id' | 'cwd' | 'gitBranch' | 'remote'>) {
  const connection = useConnectionStore()
  const environment = useEnvironmentStore()
  const assigning = ref<boolean>(false)
  const folder = shallowRef<FolderInfo>()
  const recent = shallowRef<RecentFolder[]>([])
  const webUrl = ref<string>('')
  const version = () => connection.version
  const session = () => meta().id

  watch(version, async (connected, _, cleanup) => {
    webUrl.value = ''
    if (!connected) return
    let current = true
    cleanup(() => {
      current = false
    })
    // A client without a relay URL cannot offer a session link.
    const url = await environment.webUrl().catch(() => undefined)
    if (current) webUrl.value = url ?? ''
  }, { immediate: true, flush: 'sync' })

  watch([version, session, () => meta().cwd, () => meta().remote, () => meta().gitBranch], async ([connected, , path, remote], _, cleanup) => {
    folder.value = undefined
    if (!connected || remote) return
    let current = true
    cleanup(() => {
      current = false
    })
    // Missing Git metadata hides only the repository action.
    try {
      const info = await environment.folderInfo(path)
      if (current) folder.value = info
    } catch {
      if (current) folder.value = undefined
    }
  }, { immediate: true, flush: 'sync' })

  watch([session, version, () => meta().remote], () => {
    assigning.value = false
  }, { flush: 'sync' })
  watch(assigning, async (open, _, cleanup) => {
    recent.value = []
    if (!open || !connection.version || meta().remote) return
    let current = true
    cleanup(() => {
      current = false
    })
    // Manual browsing remains available when the client has no recent folders.
    try {
      const entries = await environment.listRecentFolders()
      if (current) recent.value = entries
    } catch {
      if (current) recent.value = []
    }
  }, { flush: 'sync' })

  const sessionLink = computed<string>(() => sessionWebUrl(webUrl.value, session()))
  const repoHost = computed<string>(() => {
    const url = folder.value?.webUrl
    if (!url || !URL.canParse(url)) return ''
    const host = new URL(url).host
    return host === 'github.com' ? 'GitHub' : host
  })

  return { assigning, folder, recent, sessionLink, repoHost }
}
