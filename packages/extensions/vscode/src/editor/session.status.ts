import type { StatusBarItem } from 'vscode'
import type { FileDiffInfo } from '../client/rpc.ts'

/**
 * Track the session selected in this window and its reviewable changes.
 * @param host Status bar, session change reader and extension log for this window.
 * @returns Session accessors and updates shared by the panel, bridge and review commands.
 */
export function createSessionStatus(host: {
  unavailable: string
  status: Pick<StatusBarItem, 'command' | 'text' | 'tooltip' | 'show' | 'hide'>
  readChanges(sessionId: string): Promise<FileDiffInfo[]>
  log(line: string): void
}) {
  const { status } = host
  status.command = 'harness.reviewChanges'
  let current = ''
  let changed = 0
  let revision = 0
  const waiters: ((id: string) => void)[] = []

  async function refreshChanges() {
    const request = ++revision
    if (!current) {
      changed = 0
      status.hide()
      return
    }
    try {
      const changes = await host.readChanges(current)
      if (request !== revision) return
      changed = changes.length
    } catch (err) {
      if (request !== revision) return
      changed = 0
      status.text = `$(warning) ${host.unavailable}`
      status.tooltip = host.unavailable
      status.show()
      host.log(`could not read the session's changes: ${String(err)}`)
      return
    }
    status.text = `$(diff) ${changed} changed`
    status.tooltip = 'Review what this xlsft`s harness session changed'
    if (changed > 0) status.show()
    else status.hide()
  }

  return {
    select(id: string) {
      if (id && id !== current) {
        changed = 0
        status.hide()
      }
      current = id
      if (id) for (const resolve of waiters.splice(0)) resolve(id)
      return refreshChanges()
    },
    refreshChanges,
    sessionId: () => current,
    changedFiles: () => changed,
    whenSession: () => current ? Promise.resolve(current) : new Promise<string>(resolve => waiters.push(resolve))
  }
}
