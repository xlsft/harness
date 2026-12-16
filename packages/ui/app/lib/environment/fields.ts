import { ConnectError } from '@connectrpc/connect'
import {
  EnvironmentErrorsSchema,
  type AddSessionDirectoryResponse,
  type Environment,
  type GetFolderInfoResponse,
  type UpdateEnvironmentResponse
} from '~/gen/harness/agent/v1/agent_pb'
import { EnvironmentParseError, type EnvironmentDraft, type EnvironmentUpdate, type EnvironmentView, type FolderInfo } from './types'

/**
 * @param e Saved environment, absent for a new workspace.
 * @returns An editable snapshot detached from the RPC response.
 */
export function environmentView(e: Environment | undefined): EnvironmentView {
  return {
    folder: e?.folder ?? '',
    name: e?.name ?? '',
    worktree: e?.worktree ?? false,
    baseRef: e?.baseRef ?? '',
    additionalFolders: (e?.additionalFolders ?? []).map(f => ({
      path: f.path,
      worktree: f.worktree,
      baseRef: f.baseRef,
      exists: f.exists,
      gitBranch: f.gitBranch
    })),
    env: e?.env ?? '',
    exists: e?.exists ?? false,
    readOnly: e?.readOnly ?? false,
    updatedAt: e?.updatedAt ?? '',
    variableNames: [...(e?.variableNames ?? [])]
  }
}

/**
 * @param result Environment applied after a save or directory addition.
 * @returns The updated form and the sessions affected by this change.
 */
export function environmentUpdate(result: UpdateEnvironmentResponse | AddSessionDirectoryResponse): EnvironmentUpdate {
  return { environment: environmentView(result.environment), appliedSessionIds: result.appliedSessionIds }
}

/**
 * @param r Repository metadata returned by the agent.
 * @returns Folder menu fields without protobuf metadata.
 */
export function folderInfoView(r: GetFolderInfoResponse): FolderInfo {
  return {
    path: r.path,
    exists: r.exists,
    repositoryPath: r.repositoryPath,
    currentBranch: r.currentBranch,
    defaultBranch: r.defaultBranch,
    remoteUrl: r.remoteUrl,
    webUrl: r.webUrl,
    repo: r.repo
  }
}

/**
 * @param d Environment editor draft.
 * @returns Writable fields for a full replacement, excluding client-owned metadata.
 */
export function environmentMessage(d: EnvironmentDraft) {
  return {
    folder: d.folder,
    name: d.name ?? '',
    worktree: d.worktree ?? false,
    baseRef: d.baseRef ?? '',
    additionalFolders: (d.additionalFolders ?? []).map(f => ({ path: f.path, worktree: f.worktree ?? false, baseRef: f.baseRef ?? '' })),
    env: d.env ?? ''
  }
}

/**
 * @param err Failure from UpdateEnvironment.
 * @returns The editor's line errors when present, otherwise the original failure.
 */
export function parseErrorOf(err: unknown): unknown {
  const ce = ConnectError.from(err)
  const details = ce.findDetails(EnvironmentErrorsSchema)
  if (!details.length) return err
  return new EnvironmentParseError(details.flatMap(d => d.errors.map(e => ({ line: e.line, message: e.message }))))
}
