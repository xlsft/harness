import { ref, watch } from 'vue'
import { useNow } from '~/composables/platform/useNow'
import { createGreeting, resolveGreeting } from '~/lib/session/greeting'

const GREETING_KEY = 'harness-web-greeting'

/** @returns One greeting shared by new chats until two hours after selection. */
export function useGreeting() {
  const now = useNow()
  const cached = useState<ReturnType<typeof createGreeting> | undefined>(GREETING_KEY)
  const phrase = ref<string>('')

  function refresh(time: number) {
    if (cached.value && phrase.value && time < cached.value.expiresAt) return
    try {
      cached.value = JSON.parse(localStorage.getItem(GREETING_KEY) ?? 'null') ?? cached.value
    } catch {
      // Keep the in-memory choice when storage is blocked or malformed.
    }
    const saved = resolveGreeting(cached.value, time)
    if (saved) {
      phrase.value = saved
      return
    }
    cached.value = createGreeting(new Date(time))
    phrase.value = resolveGreeting(cached.value, time)!
    try {
      localStorage.setItem(GREETING_KEY, JSON.stringify(cached.value))
    } catch {
      // The Nuxt state still covers navigation within this tab.
    }
  }

  watch(now, refresh, { immediate: true })
  return phrase
}
