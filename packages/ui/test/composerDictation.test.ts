import { effectScope, ref } from 'vue'
import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import { useComposerDictation } from '~/composables/composer/useComposerDictation'
import { tt } from '~~/modules/locales/runtime'

afterEach(() => vi.unstubAllGlobals())

function setup(preview = false) {
  const scope = effectScope()
  onTestFinished(() => scope.stop())
  const text = ref('Draft   ')
  const send = vi.fn()
  const state = ref('idle')
  const start = vi.fn(() => {
    state.value = 'starting'
  })
  const result = Promise.withResolvers<string>()
  const stop = vi.fn(() => result.promise)
  const add = vi.fn()
  vi.stubGlobal('tt', tt)
  vi.stubGlobal('useToast', () => ({ add }))
  vi.stubGlobal('useNow', () => ref(66000))
  vi.stubGlobal('useDictation', () => ({ state, start, stop, levels: ref([0, 1]), startedAt: ref(1000) }))
  const voice = scope.run(() => useComposerDictation(text, send, preview))!
  return { scope, text, send, state, start, stop, result, add, ...voice }
}

it('shows live levels and elapsed time only after the microphone starts', async () => {
  const voice = setup()
  await voice.methods.start()
  await voice.methods.start()
  expect(voice.start).toHaveBeenCalledOnce()
  expect(voice.recording.value).toBe(false)
  voice.state.value = 'recording'
  expect(voice.recording.value).toBe(true)
  expect(voice.waveform.value).toEqual([2, 24])
  expect(voice.elapsed.value).toBe('1:05')
})

it.each(['insert', 'send', 'cancel'] as const)('handles %s once while the recorder finishes', async (action) => {
  const voice = setup()
  voice.state.value = 'recording'
  const pending = voice.methods.stop(action)
  expect(voice.recording.value).toBe(false)
  await voice.methods.stop('send')
  expect(voice.stop).toHaveBeenCalledExactlyOnceWith(action !== 'cancel')
  voice.state.value = 'transcribing'
  expect(voice.transcribing.value).toBe(true)
  expect(voice.canRecord.value).toBe(false)
  voice.state.value = 'idle'
  voice.result.resolve('spoken')
  await pending
  expect(voice.canRecord.value).toBe(true)
  expect(voice.text.value).toBe(action === 'cancel' ? 'Draft   ' : 'Draft spoken')
  expect(voice.send).toHaveBeenCalledTimes(action === 'send' ? 1 : 0)
})

it('ignores transcription after the field unmounts', async () => {
  const voice = setup()
  voice.state.value = 'recording'
  const pending = voice.methods.stop('send')
  voice.scope.stop()
  voice.result.resolve('late')
  await pending
  expect(voice.text.value).toBe('Draft   ')
  expect(voice.send).not.toHaveBeenCalled()
})

it('dismisses a preset without touching the microphone', async () => {
  const voice = setup(true)
  expect(voice.recording.value).toBe(true)
  await voice.methods.stop('cancel')
  expect(voice.canRecord.value).toBe(true)
  expect(voice.start).not.toHaveBeenCalled()
  expect(voice.stop).not.toHaveBeenCalled()
})

it('keeps the draft and re-enables dictation after transcription fails', async () => {
  const voice = setup()
  voice.state.value = 'recording'
  const pending = voice.methods.stop('send')
  voice.state.value = 'idle'
  voice.result.reject(new Error('Unavailable'))
  await pending
  expect(voice.add).toHaveBeenCalledExactlyOnceWith({ title: tt('Could not transcribe'), description: 'Unavailable', color: 'error' })
  expect(voice.canRecord.value).toBe(true)
  expect(voice.text.value).toBe('Draft   ')
  expect(voice.send).not.toHaveBeenCalled()
})
