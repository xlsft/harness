import { shallowRef } from 'vue'
import { errorText } from '~/lib/error'
import { TrackerConnectionScope, type Board, type CardDetail, type IssuesApi, type ProjectMember } from './types'

/**
 * Keep the open card and its supporting data independent of the workspace board.
 * @param client Resolve the current workspace client once per selection.
 * @returns The detail state, its loader and a reset for connection changes.
 */
export function createCardSelection(client: () => Pick<IssuesApi, 'getCard' | 'deviceIssue' | 'getBoard' | 'listMembers'>) {
  let revision = 0
  const detail = shallowRef<CardDetail>()
  const detailBoard = shallowRef<Board>()
  const members = shallowRef<ProjectMember[]>([])

  function clear() {
    detail.value = undefined
    detailBoard.value = undefined
    members.value = []
  }

  const methods = {
    reset() {
      revision++
      clear()
    },
    async loadDetail(cardId: string) {
      const request = ++revision
      if (cardId !== detail.value?.card.id) clear()
      const source = client()
      const result = await source.getCard(cardId)
      if (request !== revision) return

      // Device tracker credentials stay on the client, so the server may return only a link.
      const external = result.card.external
      let next = result
      if (!result.issue && external?.connection?.scope === TrackerConnectionScope.DEVICE) {
        try {
          next = { ...result, issue: await source.deviceIssue(external.connection.id, external.externalId) }
        } catch (error) {
          next = { ...result, issueError: errorText(error) }
        }
      }
      if (request !== revision) return
      detail.value = next

      const response = await source.getBoard(result.card.boardId)
      if (request !== revision) return
      detailBoard.value = response.board
      try {
        const users = await source.listMembers(result.card.projectId)
        if (request === revision) members.value = users
      } catch {
        // The card remains readable with assignee IDs if the directory is unavailable.
        if (request === revision) members.value = []
      }
    }
  }

  return {
    detail: detail as Readonly<typeof detail>,
    detailBoard: detailBoard as Readonly<typeof detailBoard>,
    members: members as Readonly<typeof members>,
    ...methods
  }
}
