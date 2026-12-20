import { computed, ref, shallowRef, watch } from 'vue'
import { useRecentFolders } from '~/composables/environment/useRecentFolders'
import { sessionWebUrl, type FolderInfo } from '~/lib/environment/types'
import type { SessionMeta } from '~/lib/session/types'
import { useConnectionStore } from '~/stores/connection.store'
import { useEnvironmentStore } from '~/stores/environment.store'

/**
 * Resolve optional destinations for the session details menu.
 * @param meta Current session, working directory and repository branch.
 * @param serverOnly Use the current browser origin without querying a device.
 * @returns The session URL, repository metadata and recent folder menu.
 */
export function useSessionDestinations(meta: () => Pick<SessionMeta, 'id' | 'cwd' | 'gitBranch' | 'remote'>, serverOnly = false) {
  const connection = useConnectionStore()
  const environment = useEnvironmentStore()
  const assigning = ref<boolean>(false)
  const folder = shallowRef<FolderInfo>()
  const webUrl = ref<string>('')
  const version = () => connection.version
  const session = () => meta().id

  watch(version, async (connected, _, cleanup) => {
    if (serverOnly) {
      webUrl.value = window.location.origin
      return
    }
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
    if (serverOnly || !connected || remote) return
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
  const recent = useRecentFolders(() => assigning.value && !meta().remote)

  const sessionLink = computed<string>(() => sessionWebUrl(webUrl.value, session()))
  const repoHost = computed<string>(() => {
    const url = folder.value?.webUrl
    if (!url || !URL.canParse(url)) return ''
    const host = new URL(url).host
    return host === 'github.com' ? 'GitHub' : host
  })

  return { assigning, folder, recent, sessionLink, repoHost }
}
