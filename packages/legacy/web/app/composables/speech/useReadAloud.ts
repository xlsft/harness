import { computed, ref, watch } from 'vue'
import { createSpeechPlayer } from '~/lib/speech/player'
import { errorText } from '~/lib/error'
import { useSpeechStore } from '~/stores/speech.store'
// Read aloud: one message speaks at a time, app-wide. The text-to-speech provider of Settings › Speech speaks it
// (an engine on this computer or the server's); with none chosen, or the browser's own voice chosen, the browser
// speaks it (Web Speech).
import { guessLang, speakable } from '~/lib/speech/speakable'
import { BROWSER_SPEECH_PROVIDER } from '~/lib/speech/types'

// A turn can replay under the same key while an earlier settings lookup is pending.
let playbackVersion = 0
const player = createSpeechPlayer()

const SPEECH_PREVIEW_KEY = 'speech-preview'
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
  const browserVoice = supported && !!window.speechSynthesis && typeof SpeechSynthesisUtterance !== 'undefined'
  const available = ref<boolean>(browserVoice)
  if (supported && !browserVoice) {
    watch(() => [speech.connected, speech.settingsVersion], async (_, __, cleanup) => {
      let current = true
      cleanup(() => {
        current = false
      })
      available.value = false
      if (!speech.connected) return
      try {
        const provider = (await speech.getSettings()).tts.providerId
        if (current) available.value = !!provider && provider !== BROWSER_SPEECH_PROVIDER
      } catch {
        if (current) available.value = false
      }
    }, { immediate: true })
  }

  function stop() {
    playbackVersion++
    if (browserVoice) window.speechSynthesis.cancel()
    player.stop()
    speaking.value = ''
    loading.value = ''
  }

  function browser(key: string, text: string) {
    if (!browserVoice) return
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

  async function toggle(key: string, markdown: string, onError?: (message: string) => void) {
    if (!supported) return
    if (speaking.value === key || loading.value === key) return stop()
    stop()
    const text = speakable(markdown)
    if (!text) return
    const version = playbackVersion
    loading.value = key
    let providerId = ''
    try {
      providerId = (await speech.getSettings())?.tts.providerId ?? ''
    } catch { /* no settings: the browser's voice */ }
    if (version !== playbackVersion) return
    if (!speech.connected || !providerId || providerId === BROWSER_SPEECH_PROVIDER) {
      loading.value = ''
      return browser(key, text)
    }
    speaking.value = key
    try {
      const handle = speech.synthesize(text, { plainText: true })
      await player.play(handle, () => {
        speaking.value = ''
      }, () => {
        loading.value = ''
      })
    } catch (e) {
      if (version !== playbackVersion) return
      stop()
      if (onError) return onError(errorText(e))
      toast.add({ title: 'Could not read aloud', description: errorText(e), color: 'error' })
    }
  }

  const previewing = computed<boolean>(() => (speaking.value || loading.value) === SPEECH_PREVIEW_KEY)
  const previewBlocked = computed<boolean>(() => !previewing.value && !!(speaking.value || loading.value))
  function preview(text: string, onError?: (message: string) => void) {
    if (previewBlocked.value) return
    return toggle(SPEECH_PREVIEW_KEY, text, onError)
  }

  return { speaking, loading, supported, available, toggle, stop, preview, previewing, previewBlocked }
}
