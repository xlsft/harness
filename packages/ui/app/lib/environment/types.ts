import type { Environment as EnvironmentMessage, EnvironmentError, EnvironmentFolder as EnvironmentFolderMessage, GetFolderInfoResponse, UpdateEnvironmentRequest, UpdateEnvironmentResponse } from '~/gen/harness/agent/v1/agent_pb'
import type { MessageFields } from '~~/modules/rpc/runtime/fields'

/** A working directory described by the client. */
export type EnvironmentFolder = MessageFields<EnvironmentFolderMessage>

/** The primary folder, additional directories and their saved settings. */
export type EnvironmentView = MessageFields<EnvironmentMessage>

type FolderDefaults = Partial<Pick<EnvironmentFolder, 'worktree' | 'baseRef'>>

/** Editable fields of a full replacement, excluding server-provided folder metadata. */
export type EnvironmentDraft = Pick<EnvironmentView, 'folder'> & Partial<Pick<EnvironmentView, 'name' | 'env' | 'worktree' | 'baseRef'>> & {
  additionalFolders?: (Pick<EnvironmentFolder, 'path'> & FolderDefaults)[]
}

/** Session context and validation mode for an environment edit. */
export type EnvironmentOptions = Partial<Pick<UpdateEnvironmentRequest, 'sessionId' | 'validateOnly'>>

/** Updated environment and the open sessions that received it. */
export type EnvironmentUpdate = Pick<UpdateEnvironmentResponse, 'appliedSessionIds'> & { environment: EnvironmentView }

/** Folder and repository facts reported by the client. */
export type FolderInfo = MessageFields<GetFolderInfoResponse>

/** A rejected environment variable and its one-based line number. */
export type EnvLineError = MessageFields<EnvironmentError>

/** Returned when invalid variable definitions prevent saving an environment. */
export class EnvironmentParseError extends Error {
  constructor(readonly errors: EnvLineError[]) {
    super(errors.map(e => `line ${e.line}: ${e.message}`).join('; ') || 'invalid environment variables')
    this.name = 'EnvironmentParseError'
  }
}

/** Session end reason that requires reopening the session in its new folder. */
export const FOLDER_CHANGED = 'folder_changed'

/**
 * @param webUrl Web UI address from initialization.
 * @param sessionId Session to open.
 * @returns A link for the session menu or an empty string if unavailable.
 */
export function sessionWebUrl(webUrl: string, sessionId: string): string {
  if (!webUrl || !sessionId) return ''
  return `${webUrl.replace(/\/+$/, '')}/?session=${encodeURIComponent(sessionId)}`
}
