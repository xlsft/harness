import { watch } from 'vue'
import { useIssueDrafts } from './useIssueDrafts'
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
  const createDraft = useIssueDrafts(context.act)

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
