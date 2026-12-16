import { computed, ref } from 'vue'
import { usePinnedKeys } from '~/composables/settings/usePinnedKeys'
import { useViewChoice } from '~/composables/settings/useViewChoice'
import { groupSessions, limitTree, sessionTree, type SessionGroup } from '~/lib/session/tree'
import type { SessionState } from '~/lib/session/types'

const SIDEBAR_VISIBLE_ROOTS = 5

/**
 * Project visible session history into the sidebar's pinned and grouped trees.
 * @param sessions Non-archived sessions in store order.
 * @returns Ordered sections, the grouping preference and row disclosure actions.
 */
export function useSidebarSections(sessions: () => SessionState[]) {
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

  const history = computed(() => {
    const pinned: SessionState[] = []
    const others: SessionState[] = []
    for (const session of sessions()) {
      if (session.meta.pinned) pinned.push(session)
      else others.push(session)
    }
    return { pinned, groups: groupSessions(others, grouping.value) }
  })

  function resolveGroup({ key, name, chats, sessions }: SessionGroup) {
    // A remote path belongs to another device. Project groups start locally in the main checkout.
    const local = chats ? undefined : sessions.find(item => !item.meta.remote)?.meta
    const cwd = local && grouping.value !== 'directory' ? local.worktree?.repositoryPath || local.cwd : local?.cwd || ''
    const header = { key, name, chats, cwd, pinned: pins.has(key) }
    if (closed.value[key]) return { ...header, closed: true, rows: [], more: false }
    const tree = sessionTree(sessions, folded.value)
    const visible = expanded.value[key] ? { rows: tree, more: false } : limitTree(tree, SIDEBAR_VISIBLE_ROOTS)
    return { ...header, closed: false, ...visible }
  }

  const sections = computed(() => {
    const { pinned, groups } = history.value
    const first: ReturnType<typeof resolveGroup>[] = []
    const rest: ReturnType<typeof resolveGroup>[] = []
    for (const group of groups) {
      const section = resolveGroup(group)
      if (section.pinned) first.push(section)
      else rest.push(section)
    }
    const result = [...first, ...rest]
    if (!pinned.length) return result
    return [{
      key: '\0pinned', name: 'Pinned', chats: false, cwd: '', pin: true,
      rows: sessionTree(pinned, folded.value), more: false, closed: false
    }, ...result]
  })

  return { sections, grouping, ...methods }
}
