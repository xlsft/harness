import { describe, expect, it } from 'vitest'
import { limitSound, turnSound } from '~/lib/session/notificationSound'

describe('turnSound', () => {
  it('sounds a finished turn', () => {
    expect(turnSound('working', 'idle')).toBe('done')
  })

  it('sounds a turn stopped by an error', () => {
    expect(turnSound('working', 'error')).toBe('error')
  })

  it('sounds a session that needs the user, whatever it was doing', () => {
    expect(turnSound('working', 'needs_input')).toBe('question')
    expect(turnSound('idle', 'needs_input')).toBe('question')
  })

  it('stays quiet for changes that are not news', () => {
    expect(turnSound('idle', 'working')).toBeNull()
    expect(turnSound('idle', 'idle')).toBeNull()
    expect(turnSound('working', 'waiting_for_connection')).toBeNull()
    expect(turnSound('working', 'ended')).toBeNull()
    expect(turnSound('error', 'idle')).toBeNull()
  })
})

describe('limitSound', () => {
  it('sounds a limit that asks the agent to wrap up, or that is reached', () => {
    expect(limitSound('near', 'wrap_up')).toBe('warning')
    expect(limitSound('near', 'reached')).toBe('warning')
    expect(limitSound('wrap_up', 'reached')).toBe('warning')
  })

  it('stays quiet while the limit only approaches or clears', () => {
    expect(limitSound('', 'near')).toBeNull()
    expect(limitSound('wrap_up', 'cleared')).toBeNull()
    expect(limitSound('', 'cleared')).toBeNull()
  })

  it('stays quiet for the state it already had, and for no state at all', () => {
    expect(limitSound('reached', 'reached')).toBeNull()
    expect(limitSound('near', 'near')).toBeNull()
    expect(limitSound('', '')).toBeNull()
  })
})
