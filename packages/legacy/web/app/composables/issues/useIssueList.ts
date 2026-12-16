import { computed, onScopeDispose, ref, watch, type Ref } from 'vue'
import type { CardFilterInit, CardPriority, SavedView } from '~/lib/issues/types'
import { useIssuesStore } from '~/stores/issues.store'

const ISSUE_FILTER_DELAY_MS = 200

function resolveFields(filter?: SavedView['filter']) {
  return {
    query: filter?.query ?? '',
    mine: filter?.assigneeIds.includes('me') ?? false,
    priority: filter?.priorities[0] ? String(filter.priorities[0]) : '',
    label: filter?.labels[0] ?? '',
    sort: filter?.sort || 'updated'
  }
}

/**
 * Coordinate the issue list and its saved views with the current project.
 * @param context Workspace readiness, project navigation and shared error handling.
 * @returns The editable fields, filter snapshot for saving, and list actions.
 */
export function useIssueList(context: {
  projectId: Readonly<Ref<string>>
  loaded: Readonly<Ref<boolean>>
  selectProject: (id: string) => void
  act: (action: () => Promise<unknown>) => Promise<void>
}) {
  const issues = useIssuesStore()
  let timer: ReturnType<typeof setTimeout> | undefined
  const mode = ref<'board' | 'list'>('board')
  const removing = ref<Set<string>>(new Set())
  const fields = ref<ReturnType<typeof resolveFields>>(resolveFields())
  const filter = computed<CardFilterInit>(() => {
    const { query, mine, priority, label, sort } = fields.value
    return {
      projectId: context.projectId.value,
      query,
      assigneeIds: mine ? ['me'] : [],
      priorities: priority ? [Number(priority) as CardPriority] : [],
      labels: label.trim() ? [label.trim()] : [],
      sort
    }
  })

  function cancelSearch() {
    clearTimeout(timer)
    timer = undefined
  }

  function loadList() {
    // A card change already refreshes the current filter before its debounce can fire.
    cancelSearch()
    return issues.loadList(mode.value === 'list' ? filter.value : undefined)
  }

  function applyView(view: SavedView) {
    const project = view.filter?.projectId
    mode.value = 'list'
    if (project && project !== context.projectId.value) context.selectProject(project)
    Object.assign(fields.value, resolveFields(view.filter))
  }

  function retireRemovals() {
    removing.value = new Set()
  }

  function removeView({ id }: SavedView) {
    const pending = removing.value
    if (pending.has(id)) return
    pending.add(id)
    return context.act(async () => {
      try {
        await issues.deleteSavedView({ id })
        if (pending === removing.value) await issues.loadViews()
      } catch (error) {
        if (pending === removing.value) throw error
      } finally {
        pending.delete(id)
      }
    })
  }

  onScopeDispose(retireRemovals)
  watch(() => issues.connection, retireRemovals, { flush: 'sync' })
  watch([filter, mode, context.loaded], ([next, currentMode, loaded], [previous, , wasLoaded], cleanup) => {
    void issues.loadList()
    if (!issues.connection || !loaded || currentMode !== 'list') return
    // Project switches and retries refresh immediately. Delay only edits and entering list mode.
    if (!wasLoaded || next.projectId !== previous.projectId) {
      void context.act(loadList)
      return
    }
    timer = setTimeout(() => context.act(loadList), ISSUE_FILTER_DELAY_MS)
    cleanup(cancelSearch)
  })

  return { mode, fields, filter, loadList, applyView, removeView, removing }
}
