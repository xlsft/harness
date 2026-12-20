import { ref, watch } from 'vue'
import { useConnectionActions } from '~/composables/connections/useConnectionActions'
import { InboxRequest_Kind, type InboxItem } from '~/lib/inbox/types'
import { useConnectionStore } from '~/stores/connection.store'
import { useInboxStore } from '~/stores/inbox.store'
import { tt } from '~~/modules/locales/runtime'

type Choice = {
  label: string
  title?: string
  variant?: 'primary'
  tone?: 'danger'
  run: () => Promise<unknown>
}

/**
 * Give competing answers one lock while keeping unrelated inbox controls independent.
 * @returns Quick choices for the first request, row actions and connection-scoped feedback.
 */
export function useInboxActions() {
  const inbox = useInboxStore()
  const connection = useConnectionStore()
  const error = ref<string>()
  const actions = useConnectionActions(() => connection.version, (_, message) => {
    error.value = message
  })
  watch(() => connection.version, () => {
    error.value = undefined
  }, { flush: 'sync' })

  function command(key: string, write: () => Promise<unknown>) {
    const version = connection.version
    return {
      pending: actions.busy(key),
      run() {
        if (version !== connection.version || actions.busy(key)) return
        error.value = undefined
        return actions.run(key, async () => {
          await write()
        })
      }
    }
  }

  function choices({ sessionId, open, requests, projectRun, remote }: InboxItem): Choice[] {
    const request = requests[0]
    if (!request || (remote && projectRun)) return []
    const { requestId, kind, questions, suggestedRules, oneTimeOnly } = request
    if (kind === InboxRequest_Kind.PROJECT_RUN) {
      return [{ label: tt('Resume the helpers'), variant: 'primary', run: async () => {
        if (projectRun) await inbox.resume(projectRun.id)
      } }]
    }
    if (!open) return []
    switch (kind) {
      case InboxRequest_Kind.PERMISSION: {
        const options: Choice[] = [{ label: tt('Allow'), variant: 'primary', run: () => inbox.allow(sessionId, request) }]
        if (suggestedRules.length && !oneTimeOnly) {
          options.push({ label: tt('Always allow'), title: suggestedRules[0], run: () => inbox.allow(sessionId, request, true) })
        }
        options.push({ label: tt('Deny'), tone: 'danger', run: () => inbox.deny(sessionId, requestId) })
        return options
      }
      case InboxRequest_Kind.QUESTION: {
        const question = questions[0]
        if (!question || questions.length !== 1 || question.multiSelect) return []
        return question.options.map(label => ({ label, run: () => inbox.answer(sessionId, requestId, label) }))
      }
      case InboxRequest_Kind.PLAN:
        return [{ label: tt('Approve plan'), variant: 'primary', run: () => inbox.approvePlan(sessionId, requestId) }]
      default:
        return []
    }
  }

  return {
    error,
    replies(item: InboxItem) {
      const key = JSON.stringify([item.sessionId, item.requests[0]?.requestId])
      return choices(item).map(({ run, ...button }) => ({ ...button, ...command(key, run) }))
    },
    markRead(item: InboxItem) {
      const { sessionId, unread } = item
      return command('read:' + sessionId, () => inbox.markRead(sessionId, unread))
    },
    stop(id: string) {
      return command('stop:' + id, () => inbox.interrupt(id))
    }
  }
}
