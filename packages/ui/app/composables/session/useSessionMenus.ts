import { computed } from 'vue'
import { useCopyText } from '~/composables/platform/useCopyText'
import { useTerminalRequests } from '~/composables/terminal/useTerminalRequests'
import type { RowMenuItem } from '~/lib/menu'
import { isBusyStatus } from '~/lib/session/turnState'
import type { SessionMeta } from '~/lib/session/types'
import { tt } from '~~/modules/locales/runtime'
import { isDesktop, openExternal, revealInFolder } from '~~/modules/platform/desktop'
import { useSessionDestinations } from './useSessionDestinations'
import { useWorkingFolder } from './useWorkingFolder'

/**
 * @param meta Current session details, including engine restrictions and remote ownership.
 * @returns Environment menu actions and the state of the two folder pickers.
 */
export function useSessionMenus(meta: () => SessionMeta) {
  const { assigning, folder, recent, sessionLink, repoHost } = useSessionDestinations(meta)
  const { browsing, pending, pick, choose } = useWorkingFolder(meta)
  const { openTerminal } = useTerminalRequests()
  const copy = useCopyText({ color: 'neutral' })
  const desktop = isDesktop()
  const changeDisabled = computed<boolean>(() => pending.value || isBusyStatus(meta().status))
  const branch = computed<string>(() => meta().gitBranch || 'main')
  const terminal = computed<RowMenuItem | null>(() => {
    const { remote, cwd } = meta()
    return remote ? null : { label: tt('Open in terminal'), run: () => openTerminal(cwd) }
  })

  const folderMenu = computed<(RowMenuItem | null)[]>(() => {
    const { cwd, remote, noFolder, unsupported } = meta()
    const web = folder.value?.webUrl
    const items: (RowMenuItem | null)[] = []
    if (desktop && !remote) items.push({ label: tt('Show in Finder'), run: () => revealInFolder(cwd) })
    if (!noFolder && web) items.push({ label: tt('Open repository on {0}', [repoHost.value]), run: () => openExternal(web) })
    if (!noFolder && items.length) items.push(null)
    items.push({ label: tt('Copy path'), run: () => copy(cwd, tt('Path copied')) })
    if (!remote && !noFolder && !unsupported.includes('move_folder')) {
      items.push(
        { label: tt('Change folder…'), run: () => pick('change'), disabled: changeDisabled.value },
        { label: tt('Add folder…'), run: () => pick('add'), disabled: pending.value }
      )
    }
    if (terminal.value) items.push(null, terminal.value)
    return items
  })
  const branchMenu = computed<(RowMenuItem | null)[]>(() => {
    if (meta().noFolder || (folder.value && !folder.value.repositoryPath)) return []
    const copyBranch = { label: tt('Copy branch name'), run: () => copy(branch.value, tt('Branch name copied')) }
    return terminal.value ? [copyBranch, null, terminal.value] : [copyBranch]
  })
  const relayMenu = computed<RowMenuItem[]>(() => meta().relayEnabled && sessionLink.value
    ? [
        { label: tt('Open on the web'), run: () => openExternal(sessionLink.value) },
        { label: tt('Copy link'), run: () => copy(sessionLink.value, tt('Link copied')) }
      ]
    : [])

  function assign(path?: string) {
    assigning.value = false
    if (path !== '') void pick('change', path)
  }

  return { assigning, recent, assign, browsing, choose, changeDisabled, branch, folderMenu, branchMenu, relayMenu }
}
