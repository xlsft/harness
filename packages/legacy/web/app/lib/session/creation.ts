import type { NewSessionOptions, SessionTransport } from '~~/modules/rpc/runtime/types'
import { getLifecycle, type SessionOwner } from './lifecycle'
import { sessionOptions } from './options'
import { createSessionState, sessionMeta } from './reducer'
import type { EffortName, PermissionModeName, SessionState } from './types'

type CreationOwner = SessionOwner & {
  transport: Pick<SessionTransport, 'createSession'> | null
  sessions: Record<string, SessionState>
  order: string[]
  effort: Record<string, EffortName>
  drafts: Record<string, string>
  open(id: string): void
}

type SessionChoice = Pick<NewSessionOptions, 'cwd' | 'model' | 'worktree' | 'engine' | 'acpModeId' | 'acpEffortId'> & {
  effort?: EffortName
  mode?: PermissionModeName
  forkOf?: string
}

async function createAndOpen(owner: CreationOwner, request: NewSessionOptions, local: { effort?: EffortName, draft?: string }) {
  const transport = owner.transport
  const lifecycle = getLifecycle(owner)
  if (!transport || lifecycle.disposed) throw new Error('not connected')
  const current = lifecycle.observeConnection()
  const info = await transport.createSession(request)
  // Returning the old ID would let the caller send its first message on a different client.
  if (!current()) throw new Error('not connected')
  const { id } = info
  if (local.effort) owner.effort[id] = local.effort
  owner.sessions[id] = createSessionState(id, sessionMeta(info))
  lifecycle.membership.changed(id)
  owner.order = [id, ...owner.order.filter(other => other !== id)]
  if (local.draft) owner.drafts[id] = local.draft
  owner.open(id)
  return id
}

/** Create a new session from a destination choice or fork an existing transcript at a checkpoint. */
export const creationActions = {
  async createSession(opts: SessionChoice) {
    return createAndOpen(this, {
      cwd: opts.cwd,
      model: opts.model,
      effort: opts.effort ? sessionOptions.effort[opts.effort] : undefined,
      permissionMode: opts.mode ? sessionOptions.mode[opts.mode] : undefined,
      worktree: opts.worktree,
      engine: opts.engine,
      acpModeId: opts.acpModeId,
      acpEffortId: opts.acpEffortId,
      ...(opts.forkOf && { resumeSessionId: opts.forkOf, fork: true })
    }, { effort: opts.effort })
  },

  async fork(id: string, opts: { at?: string, draft?: string } = {}) {
    const parent = this.sessions[id]
    if (!parent || !this.transport) return
    return createAndOpen(this, {
      cwd: parent.meta.cwd,
      resumeSessionId: id,
      fork: true,
      ...(opts.at && { forkAtMessageId: opts.at })
    }, { draft: opts.draft })
  }
} satisfies ThisType<CreationOwner>
