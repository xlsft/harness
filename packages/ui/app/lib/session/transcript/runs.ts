import { HookRun_Status, type HookRun } from '~/gen/harness/agent/v1/hooks_pb'
import { WorktreeSetup_State, WorktreeSetupStep_Status, type WorktreeSetup } from '~/gen/harness/agent/v1/worktree_setup_pb'
import type { HookItem, WorktreeSetupItem, WorktreeSetupStepVM } from '../types'

function hookState(st: HookRun_Status): HookItem['state'] {
  switch (st) {
    case HookRun_Status.OK: return 'ok'
    case HookRun_Status.BLOCKED: return 'blocked'
    case HookRun_Status.ERROR: return 'error'
    case HookRun_Status.TIMED_OUT: return 'timed_out'
    case HookRun_Status.CANCELED: return 'canceled'
  }
  return 'running'
}

/** Convert a hook event into a full snapshot keyed by its run ID. */
export function hookRunVM(run: HookRun): HookItem {
  return {
    kind: 'hook',
    id: run.runId,
    event: run.event,
    command: run.command,
    source: run.source,
    state: hookState(run.status),
    output: run.output,
    decision: run.decision,
    durationMs: Number(run.durationMs),
    toolName: run.toolName,
    async: run.async
  }
}

function setupState(st: WorktreeSetup_State): WorktreeSetupItem['state'] {
  switch (st) {
    case WorktreeSetup_State.SUGGESTED: return 'suggested'
    case WorktreeSetup_State.SUCCEEDED: return 'succeeded'
    case WorktreeSetup_State.FAILED: return 'failed'
    case WorktreeSetup_State.DISMISSED: return 'dismissed'
  }
  return 'running'
}

function setupStepStatus(st: WorktreeSetupStep_Status): WorktreeSetupStepVM['status'] {
  switch (st) {
    case WorktreeSetupStep_Status.RUNNING: return 'running'
    case WorktreeSetupStep_Status.OK: return 'ok'
    case WorktreeSetupStep_Status.FAILED: return 'failed'
    case WorktreeSetupStep_Status.TIMED_OUT: return 'timed_out'
    case WorktreeSetupStep_Status.CANCELED: return 'canceled'
  }
  return 'pending'
}

/** Project a setup snapshot including the latest ordered steps and their output. */
export function worktreeSetupVM(setup: WorktreeSetup): WorktreeSetupItem {
  return {
    kind: 'worktreeSetup',
    id: setup.id,
    state: setupState(setup.state),
    worktreePath: setup.worktreePath,
    configPath: setup.configPath,
    agentId: setup.agentId,
    suggestedConfig: setup.suggestedConfig,
    durationMs: Number(setup.durationMs),
    error: setup.error,
    steps: setup.steps.map(step => ({
      command: step.command,
      dir: step.dir,
      status: setupStepStatus(step.status),
      exitCode: step.exitCode,
      output: step.output,
      durationMs: Number(step.durationMs),
      error: step.error,
      manager: step.manager
    }))
  }
}
