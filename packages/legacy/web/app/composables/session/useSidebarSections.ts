import { computed, ref } from 'vue'
import { useSidebarItemOrder, useSidebarOrder } from './useSidebarOrder'
import { usePinnedKeys } from '~/composables/settings/usePinnedKeys'
import { useViewChoice } from '~/composables/settings/useViewChoice'
import { groupSessions, limitTree, sessionTree, type SessionGroup } from '~/lib/session/tree'
import type { SessionState } from '~/lib/session/types'

const SIDEBAR_GROUP_LIMIT = 5
const SIDEBAR_FLAT_LIMIT = 50

/**
 * Project visible session history into the sidebar's pinned and grouped trees.
 * @param sessions Non-archived sessions in store order.
 * @param scope Current server and account.
 * @param bindings Device folder assignments for project mode.
 * @returns Ordered sections, the grouping preference and row disclosure actions.
 */
export function useSidebarSections(sessions: () => SessionState[], scope: () => string = () => '', bindings?: () => Parameters<typeof groupSessions>[2]) {
  const grouping = useViewChoice('history')
  const pins = usePinnedKeys('groups')
  const closed = useState<Record<string, boolean>>('sidebar-closed-groups', () => ({}))
  const folded = useState<Record<string, boolean>>('sidebar-folded', () => ({}))
  const expanded = ref<Record<string, boolean>>({})

  const methods = {
    toggleGroup(key: string) {
      closed.value[key] = !closed.value[key]
    },
    toggleFold(id: string) {
      folded.value[id] = !folded.value[id]
    },
    showMore(key: string) {
      expanded.value[key] = true
    },
    togglePinGroup: pins.toggle
  }

  // Older agents omit creation dates. Keep their initial order across list polls.
  const observed = new Map<string, number>()
  let batch = 0
  const history = computed(() => {
    const list = sessions()
    const times = new Map<string, number>()
    batch += list.length
    list.forEach(({ meta }, index) => {
      if (!observed.has(meta.id)) observed.set(meta.id, batch - index)
      times.set(meta.id, Date.parse(meta.createdAt) || 0)
    })
    const ordered = [...list].sort(({ meta: a }, { meta: b }) => {
      const left = times.get(a.id)!
      const right = times.get(b.id)!
      return right - left || (left ? a.id.localeCompare(b.id) : observed.get(b.id)! - observed.get(a.id)!)
    })
    const pinned = ordered.filter(item => item.meta.pinned)
    const groups = groupSessions(ordered, grouping.value, grouping.value === 'project' ? bindings?.() : undefined)
    const first = (group: SessionGroup) => group.project ? Date.parse(group.project.createdAt) || 0 : times.get(group.sessions.at(-1)!.meta.id)!
    groups.sort((a, b) => Number(b.chats) - Number(a.chats) || first(b) - first(a))
    return {
      pinned,
      groups: groups.map(group => ({ ...group, sessions: group.sessions.filter(item => !item.meta.pinned) }))
        .filter(group => group.project || group.sessions.length)
    }
  })

  const drag = useSidebarOrder(
    () => JSON.stringify([scope(), grouping.value]),
    () => [...history.value.groups, { key: '\0pinned', sessions: history.value.pinned }]
  )

  function resolveGroup({ key, name, chats, sessions, project, folders = [] }: SessionGroup) {
    // The agent marks other profiles on this host as remote with the "this computer" device label.
    const local = chats
      ? undefined
      : (sessions.find(item => !item.meta.remote && item.meta.cwd)
        ?? sessions.find(item => item.meta.deviceName === 'this computer' && item.meta.cwd))?.meta
    const cwd = folders[0] || (local && grouping.value !== 'directory' ? local.worktree?.repositoryPath || local.cwd : local?.cwd || '')
    const header = { key, name, chats, cwd, project, folders, pinned: pins.has(key) }
    if (closed.value[key]) return { ...header, closed: true, rows: [], more: false }
    const tree = sessionTree(drag.ordered(key), folded.value)
    const limit = grouping.value === 'none' ? SIDEBAR_FLAT_LIMIT : SIDEBAR_GROUP_LIMIT
    const visible = expanded.value[key] ? { rows: tree, more: false } : limitTree(tree, limit)
    return { ...header, closed: false, ...visible }
  }

  const groupDrag = useSidebarItemOrder(
    () => JSON.stringify([scope(), grouping.value, 'groups']),
    () => {
      const pinned: SessionGroup[] = []
      const regular: SessionGroup[] = []
      for (const group of history.value.groups) {
        if (pins.has(group.key)) pinned.push(group)
        else regular.push(group)
      }
      return [{ key: 'pinned', items: pinned }, { key: 'regular', items: regular }]
    },
    { attribute: 'history-group', id: group => group.key }
  )

  const sections = computed(() => {
    const { pinned } = history.value
    const result = [...groupDrag.ordered('pinned'), ...groupDrag.ordered('regular')].map(resolveGroup)
    if (!pinned.length) return result
    return [{
      key: '\0pinned', name: 'Pinned', chats: false, cwd: '', pin: true,
      rows: sessionTree(drag.ordered('\0pinned'), folded.value), more: false, closed: false
    }, ...result]
  })

  return { sections, grouping, drag, groupDrag, ...methods }
}
