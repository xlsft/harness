import { RewindRequest_Mode as RewindMode } from '~/gen/harness/agent/v1/agent_pb'
import { useSessionStore } from '~/stores/session.store'
import { canRetry, useRecoveryStore } from '~/stores/recovery.store'
import type { EffortName } from '~/lib/session/types'
import { errorText } from '~/lib/error'
import { tt } from '~~/modules/locales/runtime'

function resolveTarget(id: string) {
  const store = useSessionStore()
  const session = store.sessions[id]
  const version = store.connectionVersion
  return {
    store,
    name: session?.meta.title || id,
    current: () => !!session && store.connectionVersion === version && store.sessions[id] === session
  }
}

/**
 * @param id Session selected in the composer.
 * @param effort Requested level to apply after an optional confirmed resume.
 * @returns Completion of the change or the corrective dialog.
 */
export async function changeSessionEffort(id: string, effort: EffortName) {
  const { store, name, current } = resolveTarget(id)
  const recovery = useRecoveryStore()
  const apply = () => store.setEffort(id, effort)
  try {
    await apply()
  } catch (cause) {
    if (!current()) return
    const reopen = /session .*not open/i.test(errorText(cause))
    if (!reopen && !canRetry(cause)) {
      store.error = errorText(cause)
      return
    }
    const before = store.sessions[id]?.meta.effort
    await recovery.offer(cause, {
      title: tt('Change reasoning effort'),
      explanation: reopen
        ? tt('Reopen “{0}” and set reasoning effort to {1}?', [name, effort])
        : tt('Try setting reasoning effort to {1} again in “{0}”?', [name, effort]),
      current: () => current() && store.sessions[id]?.meta.effort === before,
      async perform() {
        if (reopen) await store.resume(id)
        if (current()) await apply()
      }
    })
  }
}

/**
 * @param id Session explicitly selected for deletion.
 * @returns Completion of deletion or a confirmed retry against the same session.
 */
export async function deleteSessionWithRecovery(id: string) {
  const { store, name, current } = resolveTarget(id)
  const recovery = useRecoveryStore()
  const remove = () => store.deleteSession(id)
  try {
    await remove()
  } catch (cause) {
    if (!current()) return
    if (!canRetry(cause)) throw cause
    await recovery.offer(cause, {
      title: tt('Delete session'),
      explanation: tt('Try deleting “{0}” permanently again? Detached sub-sessions stay in the list.', [name]),
      destructive: true, current, perform: remove
    })
  }
}

/**
 * @param id Session containing the selected prompt.
 * @param messageId Prompt whose checkpoint should be restored.
 * @returns Completion of the rewind or the confirmed conversation-only alternative.
 */
export async function rewindSession(id: string, messageId: string) {
  const { store, name, current } = resolveTarget(id)
  const recovery = useRecoveryStore()
  const last = store.sessions[id]?.items.at(-1)
  try {
    await store.rewind(id, messageId)
  } catch (cause) {
    if (!current()) return
    // A transport failure can mean the original rewind was already applied.
    const reason = errorText(cause)
    if (!/^(?:no file history|file checkpoints are not available in this session)$/i.test(reason)
      && reason !== `no checkpoint for message ${messageId}`) throw cause
    await recovery.offer(cause, {
      title: tt('Rewind conversation only?'),
      explanation: tt('No file snapshot is available. Remove the selected message and everything after it from “{0}”? Files will stay as they are.', [name]),
      destructive: true,
      current: () => current() && store.currentId === id && !store.isBusy(id) && store.sessions[id]?.items.at(-1) === last,
      perform: () => store.rewind(id, messageId, RewindMode.CONVERSATION)
    })
  }
}
