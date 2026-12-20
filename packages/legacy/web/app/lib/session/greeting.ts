import { tt } from '~~/modules/locales/runtime'

const GREETING_POOLS = {
  morning: [
    tt('Morning! What’s first?'),
    tt('Coffee ready? Let’s get started.'),
    tt('Good morning! What’s on the agenda?'),
    tt('Early start? I’m in.'),
    tt('What shall we make this morning?'),
    tt('Fresh morning, fresh idea?')
  ],
  afternoon: [
    tt('Afternoon! What’s next?'),
    tt('What’s on the afternoon agenda?'),
    tt('Got an afternoon project in mind?'),
    tt('Afternoon brainstorm? Let’s go.'),
    tt('What should we finish before dinner?'),
    tt('How’s the day going so far?')
  ],
  evening: [
    tt('Evening sesh? Let’s do it!'),
    tt('What are we building tonight?'),
    tt('Evening! Where did we leave off?'),
    tt('Got a side project for tonight?'),
    tt('One last idea before bed?'),
    tt('What’s on your mind this evening?')
  ],
  night: [
    tt('Night owl? Me too.'),
    tt('Late-night idea? Let’s hear it.'),
    tt('Still up? What’s on your mind?'),
    tt('Midnight brainstorm? I’m in.'),
    tt('Can’t sleep? Let’s make something.'),
    tt('Quiet night. Big plans?')
  ],
  general: [
    tt('Where should we begin?'),
    tt('What’s on your mind?'),
    tt('Let’s create something new.'),
    tt('What would you like to build?'),
    tt('What should we explore?'),
    tt('Let’s bring an idea to life.'),
    tt('What are we working on?'),
    tt('What would you like to try?')
  ]
}
const GREETING_TTL_MS = 2 * 60 * 60 * 1000
const DAY_MS = 86_400_000

function resolvePeriod(hour: number) {
  if (hour < 5 || hour >= 23) return 'night'
  if (hour < 12) return 'morning'
  if (hour < 17) return 'afternoon'
  return 'evening'
}

/**
 * @param date Browser-local date at the start of the two-hour window.
 * @returns A randomly chosen pool and a stable daily position within it.
 */
export function createGreeting(date: Date) {
  const pool = Math.random() < 0.5 ? 'general' : resolvePeriod(date.getHours())
  // Use a local calendar day independent of daylight saving changes.
  const day = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS
  const seed = Math.imul(day ^ (day >>> 16), 0x45d9f3b)
  const index = (seed >>> 16) % GREETING_POOLS[pool].length
  return { pool, index, expiresAt: date.getTime() + GREETING_TTL_MS } as const
}

/**
 * @param choice Previously stored pool and position.
 * @param now Current timestamp in milliseconds.
 * @returns Localized text while the stored choice is valid.
 */
export function resolveGreeting(choice: ReturnType<typeof createGreeting> | undefined, now: number) {
  if (!choice || !Number.isSafeInteger(choice.expiresAt) || choice.expiresAt <= now || choice.expiresAt > now + GREETING_TTL_MS) return
  if (!Object.hasOwn(GREETING_POOLS, choice.pool) || !Number.isInteger(choice.index)) return
  return GREETING_POOLS[choice.pool][choice.index]
}
