import { onScopeDispose, proxyRefs, ref, watch } from 'vue'
import { useSubmissionLock } from '~/composables/forms/useFormSubmission'
import { useIssuesStore } from '~/stores/issues.store'
import { BoardScope, type CardFilterInit } from '~/lib/issues/types'

/**
 * Keep one submission lock per board name, saved view and stage input.
 * @param context Resolve current form options, report errors and refresh the affected workspace.
 * @returns Inline drafts that preserve edits made during an outstanding write.
 */
export function useIssueCreation(context: {
  act: (action: () => Promise<unknown>) => Promise<void>
  projectId: () => string
  shared: () => boolean
  filter: () => CardFilterInit
  loadBoards: (selected: string) => Promise<void>
  refreshCards: () => Promise<void>
}) {
  const issues = useIssuesStore()
  let mounted = true
  onScopeDispose(() => {
    mounted = false
  })

  function createDraft<T>(save: (name: string) => Promise<T> | undefined, refresh: (result: T) => Promise<void> | undefined) {
    const text = ref<string>('')
    const { pending, run } = useSubmissionLock()

    function submit() {
      return run(() => context.act(async () => {
        const draft = text.value
        const name = draft.trim()
        if (!name) return
        const connection = issues.connection
        const request = save(name)
        if (!request) return
        const result = await request
        if (!mounted || connection !== issues.connection) return
        if (text.value === draft) text.value = ''
        await refresh(result)
      }))
    }

    return proxyRefs({ text, pending, submit })
  }

  const board = createDraft((name) => {
    const projectId = context.projectId()
    if (!projectId) return
    const scope = context.shared() ? BoardScope.SHARED : BoardScope.PERSONAL
    return issues.createBoard({ projectId, scope, name })
  }, (created) => {
    if (created.projectId === context.projectId()) return context.loadBoards(created.id)
  })
  const view = createDraft(name => issues.saveView(name, context.filter()), issues.loadViews)

  function createCardDraft(boardId: string, stageId: string) {
    return createDraft(
      title => issues.createCard({ boardId, stageId, title }),
      () => {
        if (issues.board?.id === boardId) return context.refreshCards()
      }
    )
  }

  const stages = new Map<string, ReturnType<typeof createCardDraft>>()
  watch(() => issues.connection, () => stages.clear(), { flush: 'sync' })

  function card(boardId: string, stageId: string) {
    const key = JSON.stringify([boardId, stageId])
    let draft = stages.get(key)
    if (!draft) {
      draft = createCardDraft(boardId, stageId)
      stages.set(key, draft)
    }
    return draft
  }

  return { board, view, card }
}
