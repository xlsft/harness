import {
  RespondToPermissionRequest_Decision as Permission,
  RespondToPlanRequest_Decision as Plan
} from '~/gen/harness/agent/v1/agent_pb'
import type { SessionTransport } from '~~/modules/rpc/runtime/types'
import type { QuestionAnswerVM, QuestionReply, SessionState } from './types'

/** Shared reply values for transcript and inbox actions. Callers own optional fields and connection policy. */
export const requestReplies = {
  permission: {
    allow: Permission.ALLOW,
    always: Permission.ALLOW_ALWAYS,
    deny: Permission.DENY
  },
  plan: {
    accept_edits: Plan.APPROVE_ACCEPT_EDITS,
    manual: Plan.APPROVE_MANUAL,
    keep_planning: Plan.KEEP_PLANNING
  },
  answered(answers: QuestionAnswerVM[]): QuestionReply {
    return { outcome: 'answered', answers }
  }
} as const

/** Bind transcript replies to the session store. Only stream events resolve pending requests. */
export const requestActions = {
  async respondToPermission(id: string, requestId: string, decision: keyof typeof requestReplies.permission, rule = '', comment = '') {
    await this.transport?.respondToPermission(id, requestId, requestReplies.permission[decision], rule, comment)
  },

  async answerQuestion(id: string, requestId: string, answers: QuestionAnswerVM[]) {
    await this.transport?.answerQuestion(id, requestId, requestReplies.answered(answers))
  },

  async skipQuestion(id: string, requestId: string) {
    await this.transport?.answerQuestion(id, requestId, { outcome: 'skipped' })
  },

  async answerWithMessage(id: string, requestId: string) {
    // Omitting messageUuids asks the client to use all queued messages.
    await this.transport?.answerQuestion(id, requestId, { outcome: 'message' })
  },

  hasChatAnswer(id: string) {
    return !!this.sessions[id]?.queue.length
  },

  async respondToPlan(id: string, requestId: string, decision: keyof typeof requestReplies.plan, feedback = '') {
    await this.transport?.respondToPlan(id, requestId, requestReplies.plan[decision], feedback)
  }
} satisfies ThisType<{
  transport: Pick<SessionTransport, 'respondToPermission' | 'answerQuestion' | 'respondToPlan'> | null
  sessions: Record<string, Pick<SessionState, 'queue'>>
}>
