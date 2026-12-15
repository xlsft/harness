import { useSpeechStore } from '~/stores/speech.store'
// Read aloud: one message speaks at a time, app-wide. The text-to-speech provider of Settings › Speech speaks it
// (an engine on this computer or the server's); with none chosen, or the browser's own voice chosen, the browser
// speaks it (Web Speech).
import { guessLang, speakable } from '~/lib/speech/speakable'
import { BROWSER_SPEECH_PROVIDER } from '~/lib/speech/types'

// Transcript playback and settings previews share one player. Turn IDs can recur after a stop.
let playbackVersion = 0
let player: HTMLAudioElement | null = null
let synthesis: { cancel(): void } | null = null

const AUTO_KEY = 'harness-read-aloud-auto'

/** @returns The device preference for reading new answers aloud. */
export function useAutoReadAloud() {
  const on = useState<boolean>('read-aloud-auto', () => {
    try {
      return import.meta.client && localStorage.getItem(AUTO_KEY) === '1'
    } catch {
      return false
    }
  })
  watch(on, (v) => {
    try {
      localStorage.setItem(AUTO_KEY, v ? '1' : '0')
    } catch { /* not stored */ }
  })
  return on
}

/** @returns Shared playback state and controls for transcript answers and voice previews. */
export function useReadAloud() {
  const speech = useSpeechStore()
  const toast = useToast()
  const speaking = useState<string>('read-aloud', () => '')
  // The key being synthesized (before any sound).
  const loading = useState<string>('read-aloud-loading', () => '')
  const supported = typeof window !== 'undefined'

  function releasePlayer() {
    if (!player) return
    player.pause()
    URL.revokeObjectURL(player.src)
    player = null
  }

  function stop() {
    playbackVersion++
    if (supported && 'speechSynthesis' in window) window.speechSynthesis.cancel()
    synthesis?.cancel()
    synthesis = null
    releasePlayer()
    speaking.value = ''
    loading.value = ''
  }

  function browser(key: string, text: string) {
    if (!('speechSynthesis' in window)) return
    const version = playbackVersion
    const u = new SpeechSynthesisUtterance(text)
    const lang = guessLang(text)
    if (lang) u.lang = lang
    u.onend = u.onerror = () => {
      if (version === playbackVersion) speaking.value = ''
    }
    speaking.value = key
    window.speechSynthesis.speak(u)
  }

  async function toggle(key: string, markdown: string) {
    if (!supported) return
    if (speaking.value === key || loading.value === key) return stop()
    stop()
    const text = speakable(markdown)
    if (!text) return
    const version = playbackVersion
    let providerId = ''
    try {
      providerId = (await speech.getSettings())?.tts.providerId ?? ''
    } catch { /* no settings: the browser's voice */ }
    if (version !== playbackVersion) return
    if (!speech.connected || !providerId || providerId === BROWSER_SPEECH_PROVIDER) return browser(key, text)

    loading.value = key
    speaking.value = key
    try {
      const handle = speech.synthesize(text, { plainText: true })
      synthesis = handle
      const { audio } = await handle.done
      if (version !== playbackVersion) return
      synthesis = null
      player = new Audio()
      player.src = URL.createObjectURL(audio)
      player.onended = player.onerror = () => {
        if (version !== playbackVersion) return
        releasePlayer()
        speaking.value = ''
      }
      loading.value = ''
      await player.play()
    } catch (e) {
      if (version !== playbackVersion) return
      stop()
      toast.add({ title: 'Could not read aloud', description: e instanceof Error ? e.message.replace(/^\[\w+\]\s*/, '') : String(e), color: 'error' })
    }
  }

  return { speaking, loading, supported, toggle, stop }
}
