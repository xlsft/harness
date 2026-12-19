// Show targets (the Show tool): `show` opens the matching pane in the open session and hands it the target
// ('show-target', taken by the Files, Diff or Browser pane once it is mounted). The pane joins the layout like
// any pane opened by hand, so the layout rules apply (details steps aside, a new pane stacks when tight).
//
// `useShowRequests` (mounted once, by the session page) follows the agent's ShowRequested events: a request is
// applied once, when its session is the open one, so a request for a session in the background waits until the
// user opens it. Requests already applied in this browser are remembered, so a reload does not reopen them.
import { shownHistory } from '~/lib/session/shown'
import type { ShowRequest, ShowTarget } from '~/lib/session/types'
import { canOpenInEditor, showPane } from '~/utils/show'
import { ideHost } from '~~/modules/platform/ide'

/** Whether `req` still has to be applied, given the ids applied so far; returns the updated list when it does. */
export function takeShowRequest(req: ShowRequest | null | undefined, shown: string[]): string[] | null {
  return req ? shownHistory.append(shown, req.id) : null
}

export function useShow() {
  const { openPane } = usePanes()
  const target = useState<ShowTarget | null>('show-target', () => null)

  function show(t: ShowTarget) {
    // In an editor, a file and a file's changes open there, natively.
    const host = canOpenInEditor(t) ? ideHost() : undefined
    if (host && t.kind === 'file') {
      host.post({ type: 'open-file', path: t.path, line: t.lineStart, endLine: t.lineEnd })
      return
    }
    if (host && t.kind === 'diff') {
      host.post({ type: 'open-diff', sessionId: useSessionStore().currentId, path: t.path })
      return
    }
    target.value = { ...t }
    openPane(showPane(t))
  }

  return { show, target }
}

export function useShowRequests() {
  const store = useSessionStore()
  const { show } = useShow()
  const shown = useState<string[]>('show-applied', () => shownHistory.read('show'))

  watch(() => [store.currentId, store.current?.showRequest?.id], () => {
    const req = store.current?.showRequest
    const next = takeShowRequest(req, shown.value)
    if (!req || !next) return
    shown.value = next
    shownHistory.save('show', next)
    show(req.target)
  }, { immediate: true })
}
