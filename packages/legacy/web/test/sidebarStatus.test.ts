// XH-16: the sidebar tells a working session from one waiting for the user — same small spinner, accent vs warn.
import { describe, expect, it } from 'vitest'
import { sessionMark } from '~/lib/session/statusMark'
import type { SessionState } from '~/lib/session/types'

const session = (meta: Record<string, unknown> = {}) => ({ meta: { status: 'idle', ...meta } }) as Pick<SessionState, 'meta'>

describe('the sidebar session mark', () => {
  it('spins in accent while working and in warn while the agent needs the user', () => {
    expect(sessionMark(session({ status: 'working' }))).toEqual({ loader: true, cls: 'text-accent', label: 'Working' })
    expect(sessionMark(session({ status: 'needs_input' }))).toEqual({ loader: true, cls: 'text-warn', label: 'Needs input' })
  })

  it('keeps the failure, pull request and lines marks', () => {
    expect(sessionMark(session({ status: 'error' }))).toEqual({ text: 'fail', cls: 'text-bad' })
    expect(sessionMark(session({ pullRequest: { number: 12 } }))).toEqual({ text: 'PR 12', cls: 'text-muted' })
    expect(sessionMark(session({ additions: 34 }))).toEqual({ text: '+34', cls: 'text-ok' })
    expect(sessionMark(session())).toBeNull()
  })

  it('shows a running state ahead of a pull request or added lines', () => {
    expect(sessionMark(session({ status: 'working', pullRequest: { number: 3 }, additions: 5 }))?.loader).toBe(true)
    expect(sessionMark(session({ status: 'needs_input', additions: 5 }))?.cls).toBe('text-warn')
  })
})
