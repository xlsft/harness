import type { SessionInfo } from '~/gen/harness/agent/v1/agent_pb'
import { openExternal } from '~~/modules/platform/desktop'
import { computed, ref, watch } from 'vue'
import { useSearchResults } from './useSearchResults'
import { useSessionNavigation } from '~/composables/session/useSessionNavigation'
import { ARTIFACT_VIEW, type TranscriptHit } from '~/lib/library/types'
import { parseSearchQuery, type SearchKind } from '~/lib/search'
import { basename } from '~/utils/format'
import { tt } from '~~/modules/locales/runtime'
import type { IconName } from '~~/modules/ui/utils/icons'
import { resolveListIndex } from '~~/modules/ui/utils/navigation'

const SEARCH_ATTENTION_LIMIT = 4
const SEARCH_RECENT_LIMIT = 30
const SEARCH_SESSION_PREVIEW = 6
const SEARCH_PROJECT_PREVIEW = 4

interface Item { key: string, icon: IconName, label: string, hint?: string, retry?: boolean, run: () => void }
interface Group { title: string, items: Item[], empty?: string }

// Match in order, so "hrns pln" finds "harness plan".
function matches(text: string, needle: string) {
  let start = 0
  const haystack = text.toLowerCase()
  for (const character of needle) {
    const index = haystack.indexOf(character, start)
    if (index < 0) return false
    start = index + character.length
  }
  return true
}

/**
 * Merge local shortcuts and independent search sources while keeping the user's selection stable.
 * @param host Browser sessions available for navigation.
 * @returns Search visibility, scope, grouped rows and shared keyboard and pointer commands.
 */
export function useSearchPalette(host?: { sessions: SessionInfo[], select: (id: string) => void, create: () => void }) {
  const { open, prefill } = useSearch()
  const store = useSessionStore()
  const { openSession, newSession } = useSessionNavigation('link')
  const settings = useSettingsModal()
  const { show } = useShow()
  const { openArtifact } = useArtifactOpen()
  const tab = ref<SearchKind>('all')
  const query = ref<string>('')
  const selectedKey = ref<string>()
  const parsed = computed(() => parseSearchQuery(query.value))
  const kind = computed<SearchKind>(() => parsed.value.kind ?? tab.value)
  const text = computed<string>(() => parsed.value.text)

  watch(open, (visible) => {
    if (!visible) return
    query.value = prefill.value
    prefill.value = ''
    tab.value = 'all'
  }, { immediate: true })

  const { files, transcripts, artifacts, failures, scopeLimit } = useSearchResults(open, text, kind, () => {
    const meta = store.current?.meta
    return meta?.remote ? undefined : meta?.id
  })

  const projects = computed(() => {
    const counts = new Map<string, number>()
    for (const { meta } of store.orderedSessions) {
      if (!meta.remote && !meta.noFolder) counts.set(meta.cwd, (counts.get(meta.cwd) ?? 0) + 1)
    }
    return [...counts].map(([cwd, count]) => ({ cwd, count, label: basename(cwd) }))
  })

  const shortcuts = computed<Item[]>(() => [
    { key: 'a:new', icon: 'plus', label: tt('New session'), run: () => host ? host.create() : newSession() },
    { key: 'a:settings', icon: 'settings', label: tt('Settings'), run: () => settings.open() }
  ])

  function createSessionItem(result: (typeof store.orderedSessions)[number] | TranscriptHit): Item {
    const source = 'meta' in result ? result.meta : result
    const transcript = 'sessionId' in source
    const id = transcript ? source.sessionId : source.id
    const savedTitle = transcript && store.sessions[id]?.meta.title
    return {
      key: transcript ? `t:${id}` : `s:${id}`,
      icon: source.remote ? 'monitor' : 'chat',
      label: savedTitle || source.title || 'Untitled session',
      hint: transcript ? source.snippet : source.noFolder ? tt('No folder') : basename(source.cwd),
      run: () => openSession(id)
    }
  }

  function serverItem(info: SessionInfo): Item {
    return {
      key: 's:' + info.id, icon: info.noFolder ? 'chat' : 'monitor',
      label: info.title || tt('Untitled session'), hint: info.deviceName,
      run: () => host?.select(info.id)
    }
  }

  const groups = computed<Group[]>(() => {
    const all = kind.value === 'all'
    const needle = text.value.toLowerCase().replace(/\s+/g, '')
    const result: Group[] = []
    function add(title: string, items: Item[], empty?: string, scope?: SearchKind) {
      const failure = scope && failures[scope]
      if (failure) items.push({ key: `retry:${scope}`, icon: 'retry', label: tt('Try again'), hint: failure.message, retry: true, run: failure.retry })
      if (items.length || empty) result.push({ title, items, empty })
    }

    if (all || kind.value === 'sessions') {
      const sessions = store.orderedSessions
      if (host) {
        const listed = host.sessions.filter(item => !needle || matches(item.title, needle)).slice(0, all ? SEARCH_SESSION_PREVIEW : SEARCH_RECENT_LIMIT)
        add(needle ? tt('Sessions') : tt('Recents'), listed.map(serverItem))
        const ids = new Set(host.sessions.map(item => item.id))
        const hits = transcripts.value.flatMap(hit => 'info' in hit && hit.info && ids.has(hit.info.id) && !listed.some(item => item.id === hit.info?.id) ? [serverItem(hit.info)] : [])
        add(tt('In transcripts'), hits, undefined, 'sessions')
      } else if (needle) {
        const hits = sessions.filter(({ meta }) => matches(`${meta.title} ${basename(meta.cwd)}`, needle))
        add(tt('Sessions'), hits.slice(0, all ? SEARCH_SESSION_PREVIEW : scopeLimit).map(createSessionItem))
        add(tt('In transcripts'), transcripts.value.flatMap(hit => 'sessionId' in hit ? [createSessionItem(hit)] : []), undefined, 'sessions')
      } else {
        const attention = sessions.filter(({ meta }) => meta.status === 'needs_input' || meta.status === 'error' || meta.unread).slice(0, SEARCH_ATTENTION_LIMIT)
        const seen = new Set(attention.map(({ meta }) => meta.id))
        add(tt('Needs attention'), attention.map(createSessionItem))
        add(tt('Recents'), sessions.filter(({ meta }) => !seen.has(meta.id)).slice(0, all ? SEARCH_SESSION_PREVIEW : SEARCH_RECENT_LIMIT).map(createSessionItem))
      }
    }
    if (kind.value === 'code' && !needle) add(tt('Files'), [], tt('Type to find files in this session.'))
    if (needle && (all || kind.value === 'code')) {
      add(tt('Code'), files.value.map(path => ({
        key: `f:${path}`, icon: 'file', label: basename(path), hint: path,
        run: () => show({ kind: 'file', path, lineStart: 0, lineEnd: 0 })
      })), undefined, 'code')
    }
    if (kind.value === 'artifacts' || (all && needle)) {
      add(tt('Artifacts'), artifacts.value.map((artifact) => {
        const view = ARTIFACT_VIEW[artifact.kind]
        return {
          key: `r:${artifact.id}`, icon: view.icon, label: artifact.title,
          hint: `${view.label}${artifact.mine ? '' : ` · ${artifact.ownerName || tt('Shared')}`}`,
          run: () => host ? openExternal(new URL('/artifact/' + encodeURIComponent(artifact.id), window.location.origin).href) : openArtifact(artifact.id)
        }
      }), needle ? undefined : tt('Nothing published yet.'), 'artifacts')
    }
    if (kind.value === 'projects' || (all && needle)) {
      const hits = projects.value.filter(project => matches(project.label, needle))
      add(tt('Projects'), hits.slice(0, all ? SEARCH_PROJECT_PREVIEW : scopeLimit).map(({ cwd, count, label }) => ({
        key: `p:${cwd}`, icon: 'folder', label,
        hint: `${cwd.replace(/^\/Users\/[^/]+/, '~')} · ${count} ${count === 1 ? 'session' : 'sessions'}`,
        run: () => newSession(cwd)
      })))
    }
    if (all) add(tt('Actions'), shortcuts.value.filter(item => matches(item.label, needle)))
    return result
  })

  const rows = computed<Item[]>(() => groups.value.flatMap(group => group.items))
  const active = computed(() => rows.value.find(item => item.key === selectedKey.value) ?? rows.value[0])
  watch([text, kind, open], () => {
    selectedKey.value = undefined
  })

  const actions = {
    chooseKind(value: SearchKind) {
      if (parsed.value.kind) query.value = parsed.value.text
      tab.value = value
    },
    move(key: string) {
      const index = active.value ? rows.value.indexOf(active.value) : -1
      const next = resolveListIndex(key, index, rows.value.length)
      if (next !== undefined) selectedKey.value = rows.value[next]?.key
    },
    select(item = active.value) {
      if (!open.value || !item || !rows.value.includes(item)) return
      if (!item.retry) open.value = false
      item.run()
    }
  }
  return { open, query, kind, groups, active, selectedKey, actions }
}
