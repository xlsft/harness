import { computed } from 'vue'
import { CHAT_REACTIONS } from '../../../../../shared/reactions'

/** @returns The default reaction on this device for the current server and signed-in account. */
export function useReaction() {
  const store = useSessionStore()
  const toast = useToast()
  const saved = useState<Record<string, string>>('account-reactions', () => ({}))
  const key = computed<string>(() => JSON.stringify(['harness-reaction', store.account?.server, store.userEmail]))
  const current = computed<string>(() => {
    try {
      const emoji = saved.value[key.value] ?? localStorage.getItem(key.value)
      if (emoji && Object.hasOwn(CHAT_REACTIONS, emoji)) return emoji
    } catch {
      // Storage can be unavailable in an embedded webview.
      return '👍'
    }
    return '👍'
  })

  function select(emoji: string) {
    if (!Object.hasOwn(CHAT_REACTIONS, emoji)) return
    saved.value[key.value] = emoji
    try {
      localStorage.setItem(key.value, emoji)
    } catch {
      toast.add({ title: tt('Could not save the default reaction.'), color: 'error' })
    }
  }

  return { current, select }
}
