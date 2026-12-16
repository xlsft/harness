import type { FolderProject } from './types'

/**
 * @param links Bindings reported by this device.
 * @param cwd Directory of the session group.
 * @returns The closest binding on the folder or one of its ancestors.
 */
export function resolveFolderLink(links: readonly FolderProject[], cwd: string) {
  let best: FolderProject | undefined
  for (const link of links) {
    if (cwd !== link.folder && !cwd.startsWith(link.folder + '/')) continue
    if (!best || link.folder.length > best.folder.length) best = link
  }
  return best
}
