// The small mark a session row shows at its right: a failure, a running spinner (accent while working, warn while
// the agent waits for the user), a pull request number or the lines added. Unread has its own dot, before this.
import { tt } from '~~/modules/locales/runtime'
import type { SessionState } from './types'

export interface SessionMark {
  text?: string
  cls: string
  // A running state: a small spinner, in its own colour, instead of text.
  loader?: boolean
  label?: string
}

export function sessionMark(s: Pick<SessionState, 'meta'>): SessionMark | null {
  if (s.meta.status === 'error') return { text: 'fail', cls: 'text-bad' }
  if (s.meta.status === 'working') return { loader: true, cls: 'text-accent', label: tt('Working') }
  if (s.meta.status === 'needs_input') return { loader: true, cls: 'text-warn', label: tt('Needs input') }
  if (s.meta.pullRequest) return { text: `PR ${s.meta.pullRequest.number}`, cls: 'text-muted' }
  if (s.meta.additions) return { text: `+${s.meta.additions}`, cls: 'text-ok' }
  return null
}
