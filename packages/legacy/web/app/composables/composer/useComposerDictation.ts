import { computed, nextTick, onScopeDispose, ref, type Ref } from 'vue'
import { errorText } from '~/lib/error'

const DICTATION_PREVIEW_WAVE = [4, 8, 14, 10, 18, 22, 16, 9, 6, 12, 20, 24, 18, 11, 7, 5, 9, 15, 21, 17, 12, 8, 6, 10, 16, 22, 19, 13, 8, 5, 7, 12, 18, 23, 20, 14, 9, 6, 4, 8, 13, 19, 24, 18, 12, 7, 5, 9, 14, 20, 16, 10, 6, 4, 7, 11, 15, 10, 6, 4]

/**
 * Bind the microphone to the current draft and its guarded send action.
 * @param text Editable message shared with the field.
 * @param send Submit through the same checks as the keyboard and send button.
 * @param preview Show the recording preset without opening the microphone.
 * @returns Recording controls, elapsed time and waveform for the message box.
 */
export function useComposerDictation(text: Ref<string>, send: () => void, preview = false) {
  const dictation = useDictation(() => methods.stop('insert'))
  const now = useNow()
  const toast = useToast()
  const state = ref<{ previewStart?: number, stopping?: boolean }>({ previewStart: preview ? Date.now() : undefined })
  let disposed = false

  const methods = {
    async start() {
      if (!canRecord.value) return
      try {
        await dictation.start()
      } catch (cause) {
        if (!disposed) toast.add({ title: tt('Dictation'), description: errorText(cause), color: 'error' })
      }
    },
    async stop(action: 'cancel' | 'insert' | 'send') {
      if (!recording.value) return
      if (state.value.previewStart !== undefined) {
        state.value.previewStart = undefined
        return
      }
      // The recorder stays active until the browser delivers its final audio chunk.
      state.value.stopping = true
      try {
        const said = await dictation.stop(action !== 'cancel')
        if (disposed || action === 'cancel') return
        if (!said) {
          toast.add({ title: tt('Could not transcribe'), color: 'error' })
          return
        }
        text.value = (text.value ? text.value.replace(/\s*$/, ' ') : '') + said
      } catch (cause) {
        if (!disposed) toast.add({ title: tt('Could not transcribe'), description: errorText(cause), color: 'error' })
        return
      } finally {
        state.value.stopping = undefined
      }
      if (action !== 'send') return
      await nextTick()
      if (!disposed) send()
    }
  }

  const canRecord = computed<boolean>(() => dictation.state.value === 'idle' && !state.value.stopping && state.value.previewStart === undefined)
  const recording = computed<boolean>(() => !state.value.stopping && (state.value.previewStart !== undefined || dictation.state.value === 'recording'))
  const transcribing = computed<boolean>(() => dictation.state.value === 'transcribing')
  const waveform = computed<number[]>(() => state.value.previewStart !== undefined
    ? DICTATION_PREVIEW_WAVE
    : dictation.levels.value.map(level => 2 + level * 22))
  const elapsed = computed<string>(() => {
    const start = state.value.previewStart ?? dictation.startedAt.value
    const seconds = Math.max(0, Math.floor((now.value - start) / 1000))
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  })

  onScopeDispose(() => {
    disposed = true
  })

  return { recording, transcribing, canRecord, elapsed, waveform, methods }
}
