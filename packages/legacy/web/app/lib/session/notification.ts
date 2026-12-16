import { tt } from '~~/modules/locales/runtime'
import { speakable } from '~/lib/speech/speakable'
import { transcriptItems } from './transcript/items'
import type { SessionState } from './types'

const NOTIFICATION_LENGTH = 180
const NOTIFICATION_SOURCE_LIMIT = 4096

function resolvePreview(source: string) {
  return speakable(source.slice(0, NOTIFICATION_SOURCE_LIMIT)).replace(/\s+/g, ' ')
}

/**
 * @param session Session with a newly visible asynchronous card.
 * @returns The visible question text for a system banner.
 */
export function resolvePostedQuestion(session: SessionState) {
  const card = session.postedQuestion && transcriptItems.find(session, 'question', session.postedQuestion)
  return card ? resolveBanner(resolvePreview(card.items.map(item => item.question).join(' '))) : ''
}

function resolveRequest(session: SessionState) {
  const question = session.pendingQuestion && transcriptItems.find(session, 'question', session.pendingQuestion)
  if (question) return question.items.map(item => item.question).join(' ')
  const permission = session.pendingPermission && transcriptItems.find(session, 'permission', session.pendingPermission)
  if (permission) {
    const tool = transcriptItems.find(session, 'tool', permission.toolUseId)
    const action = tool?.title || tool?.summary || permission.toolName
    return [tt('Allow {0}?', [action]), permission.reason].filter(Boolean).join(' ')
  }
  const plan = session.pendingPlan && transcriptItems.find(session, 'plan', session.pendingPlan)
  if (plan) {
    const title = resolvePreview(plan.plan) || plan.planFilePath
    return title ? tt('Review plan · {0}', [title]) : tt('A plan to approve')
  }
  const access = session.pendingComputerAccess && transcriptItems.find(session, 'computerAccess', session.pendingComputerAccess)
  if (access) return tt('Allow computer access? {0}', [access.reason || access.apps.map(app => app.name).join(', ')])
  const review = session.pendingDemoReview && transcriptItems.find(session, 'demoSkillReview', session.pendingDemoReview)
  if (review) return tt('Review skill · {0}', [review.name])
  return ''
}

function resolveResult(session: SessionState) {
  let action = ''
  let ended = false
  for (let i = session.items.length - 1; i >= 0; i--) {
    const item = session.items[i]!
    if (item.kind === 'user') break
    if (item.kind === 'turn') {
      if (ended || action) break
      ended = true
      if (item.result === 'interrupted') return tt('Stopped')
      if (item.errorMessage) return item.errorMessage
      if (item.result === 'max_turns') return tt('Turn limit reached')
    }
    if (item.kind === 'notice' && item.level === 'error' && session.meta.status === 'error') return item.text
    if (item.kind === 'tool' && !action) action = item.title || item.summary || item.name
    if (item.kind === 'assistant' && !item.streaming) {
      const reply = item.blocks.filter(block => block.type === 'text').map(block => block.text).join(' ').trim()
      if (reply) return action || reply
    }
  }
  return action
}

/**
 * @param session Session at the time of the status transition.
 * @returns A single banner line from the active request or latest turn.
 */
export function resolveNotificationBody(session: SessionState): string {
  const status = session.meta.status
  const source = status === 'needs_input' ? resolveRequest(session) : resolveResult(session)
  const text = resolvePreview(source)
  if (!text) {
    if (status === 'needs_input') return tt('Needs your input')
    return status === 'error' ? tt('Stopped with an error') : tt('Finished')
  }
  return resolveBanner(status === 'error' ? tt('Failed · {0}', [text]) : text)
}

function resolveBanner(body: string) {
  const chars = Array.from(body)
  if (chars.length <= NOTIFICATION_LENGTH) return body
  const start = chars.slice(0, NOTIFICATION_LENGTH - 1).join('')
  const space = start.lastIndexOf(' ')
  return (space > NOTIFICATION_LENGTH * 0.75 ? start.slice(0, space) : start.trimEnd()) + '…'
}
