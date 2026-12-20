import { computed, shallowRef, watch } from 'vue'
import type { RowMenuItem } from '~/lib/menu'
import type { SessionMeta } from '~/lib/session/types'
import { tt } from '~~/modules/locales/runtime'
import { useSessionDestinations } from '~/composables/session/useSessionDestinations'
import { useTerminalRequests } from '~/composables/terminal/useTerminalRequests'
import { isDesktop, listFolderTargets, openExternal, openFolder, openWithDefaultApp } from '~~/modules/platform/desktop'

/**
 * @param meta Selected session and local folder.
 * @param visible Whether the title menu is open.
 * @param serverOnly Resolve browser destinations without a local agent.
 * @returns Launch actions supported by this host and the current session.
 */
export function useSessionOpen(meta: () => SessionMeta, visible: () => boolean | undefined, serverOnly = false) {
  const ssh = useSshStore()
  const { openTerminal } = useTerminalRequests()
  const { openPane } = usePanes()
  const { sessionLink, folder, repoHost } = useSessionDestinations(meta, serverOnly)
  const installed = shallowRef<string[]>()
  const targets = computed<RowMenuItem[]>(() => {
    const { remote, cwd, noFolder, relayEnabled } = meta()
    const items: RowMenuItem[] = []
    if (relayEnabled && sessionLink.value) items.push({ label: tt('Open on the web'), run: () => openExternal(sessionLink.value) })
    if (!remote && cwd && !noFolder) {
      if (isDesktop() && !ssh.host) {
        for (const label of installed.value ?? []) items.push({ label, run: () => openFolder(label, cwd) })
        items.push({ label: tt('File manager'), run: () => openWithDefaultApp(cwd) })
      }
      items.push({ label: tt('Files'), run: () => openPane('files') },
        { label: tt('Integrated terminal'), run: () => openTerminal(cwd) })
      const url = folder.value?.webUrl
      if (url) items.push({ label: repoHost.value, run: () => openExternal(url) })
    }
    return items
  })
  watch(visible, async (open) => {
    if (!open) return
    if (!isDesktop() || ssh.host || meta().remote || meta().noFolder) return
    try {
      installed.value = await listFolderTargets()
    } catch {
      // Older shells still support the default folder opener.
      installed.value = undefined
    }
  })
  return { targets, sessionLink, feedback: () => openExternal('https://github.com/xlsft/harness/issues/new/choose') }
}
