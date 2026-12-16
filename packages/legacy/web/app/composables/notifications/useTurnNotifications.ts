// System notifications when a session needs you and you are not looking: a turn finished, a turn stopped
// with an error, or the agent waits for input (a permission, a question, a plan). Nothing is sent while the
// window has focus, and a session notifies at most once per COOLDOWN_MS. Each notification carries its own
// sound (lib/session/notificationSound.ts); a provider limit that turns serious gets one without a banner.
import { notify } from '~~/modules/platform/desktop'
import { limitSound, turnSound } from '~/lib/session/notificationSound'
import { playSound } from '~/lib/sound'
import { resolveNotificationBody, resolvePostedQuestion } from '~/lib/session/notification'

const COOLDOWN_MS = 30_000
const LIMIT_COOLDOWN_MS = 10 * 60_000

/** Send turn updates and limit alerts while the window is in the background. */
export function useTurnNotifications() {
  const store = useSessionStore()
  const last: Record<string, number> = {}
  const lastLimit: Record<string, number> = {}

  watch(() => store.sessionList.map(s => [s.meta.id, { status: s.meta.status, posted: s.postedQuestion }] as const), (now, before) => {
    const prev = new Map(before ?? [])
    for (const [id, { status, posted }] of now) {
      const was = prev.get(id)
      if (!store.deviceSettings.notifications || !was || document.hasFocus()) continue
      const asking = posted && posted !== was.posted
      if (!asking && was.status === status) continue
      const sound = asking ? 'question' : turnSound(was.status, status)
      const session = store.sessions[id]
      if (!session || !sound || Date.now() - (last[id] ?? 0) < COOLDOWN_MS) continue
      const body = asking ? resolvePostedQuestion(session) : resolveNotificationBody(session)
      if (!body) continue
      last[id] = Date.now()
      void notify(session.meta.title || 'xlsft`s harness', body, sound).catch(() => {
        console.warn('Could not display the turn notification')
      })
    }
  })

  watch(() => store.sessionList.map(s => [s.meta.id, s.usageLimit?.state ?? ''] as const), (now, before) => {
    const prev = new Map(before ?? [])
    for (const [id, state] of now) {
      const was = prev.get(id)
      if (!store.deviceSettings.notifications || !was || document.hasFocus()) continue
      const sound = limitSound(was, state)
      if (!sound || Date.now() - (lastLimit[id] ?? 0) < LIMIT_COOLDOWN_MS) continue
      lastLimit[id] = Date.now()
      playSound(sound)
    }
  })
}
