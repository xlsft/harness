// Which notification sound a change of a session's state calls for (lib/sound.ts plays it). The four sounds are one
// family and differ by motif, so the meaning has to stay put: up is good, a rise asks for you, down is trouble.
import type { SoundName } from '~/lib/sound'
import type { Status, UsageLimitStateName } from './types'

/** The sound of a session that went from `was` to `status`, or null when that change is not news. */
export function turnSound(was: Status, status: Status): SoundName | null {
  if (status === 'needs_input') return 'question'
  if (was === 'working' && status === 'idle') return 'done'
  if (was === 'working' && status === 'error') return 'error'
  return null
}

/** The provider limit just got serious (it asks to wrap up, or it is reached); '' is "no limit reported yet". */
export function limitSound(was: UsageLimitStateName | '', state: UsageLimitStateName | ''): SoundName | null {
  if (!state || state === was) return null
  return state === 'wrap_up' || state === 'reached' ? 'warning' : null
}
