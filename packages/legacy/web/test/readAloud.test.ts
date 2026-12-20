// @vitest-environment happy-dom
import { ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useReadAloud } from '~/composables/speech/useReadAloud'

const speech = vi.hoisted(() => ({ connected: true, getSettings: vi.fn(), synthesize: vi.fn() }))
vi.mock('~/stores/speech.store', () => ({ useSpeechStore: () => speech }))

const speak = vi.fn()
const toast = vi.fn()

beforeEach(() => {
  vi.stubGlobal('useState', (_key: string, initial: () => string) => ref(initial()))
  vi.stubGlobal('useToast', () => ({ add: toast }))
  vi.stubGlobal('speechSynthesis', { cancel: vi.fn(), speak })
  vi.stubGlobal('SpeechSynthesisUtterance', class {
    text: string

    constructor(text: string) {
      this.text = text
    }
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

describe('read aloud cancellation', () => {
  it('keeps previews from interrupting a loading or speaking message', async () => {
    const reader = useReadAloud()
    speech.getSettings.mockResolvedValue({ tts: { providerId: 'browser' } })
    const reading = reader.toggle('turn', 'Answer')
    expect(reader.previewBlocked.value).toBe(true)
    await reader.preview('Preview')
    await reading
    await reader.preview('Preview')
    expect(speak).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ text: 'Answer' }))
    reader.stop()
    await reader.preview('Preview')
    expect(reader.previewing.value).toBe(true)
    await reader.preview('Preview')
    expect(reader.previewing.value).toBe(false)
  })

  it('does not start synthesis if stopped while provider settings were loading', async () => {
    const reader = useReadAloud()
    const settings = Promise.withResolvers<unknown>()
    speech.getSettings.mockReturnValueOnce(settings.promise)
    const reading = reader.toggle('turn', 'First')
    reader.stop()
    settings.resolve({ tts: { providerId: 'piper' } })
    await reading
    expect(speech.synthesize).not.toHaveBeenCalled()
    expect(reader.speaking.value).toBe('')
  })

  it('ignores late browser fallback and completion callbacks when replaying the same turn', async () => {
    const reader = useReadAloud()
    const settings = Promise.withResolvers<unknown>()
    speech.getSettings.mockReturnValueOnce(settings.promise).mockResolvedValue({ tts: { providerId: 'browser' } })
    const stale = reader.toggle('turn', 'Old')
    reader.stop()
    await reader.toggle('turn', 'New')
    settings.reject(new Error('Disconnected'))
    await stale
    expect(speak).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ text: 'New' }))

    reader.stop()
    await reader.toggle('turn', 'Replay')
    speak.mock.calls[0]![0].onend()
    expect(reader.speaking.value).toBe('turn')
    speak.mock.calls[1]![0].onend()
    expect(reader.speaking.value).toBe('')
  })

  it('releases the active audio on stop and ignores a late completion for the same key', async () => {
    const reader = useReadAloud()
    const pause = vi.fn()
    const revokeObjectURL = vi.fn()
    const players: { onended?: () => void }[] = []
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:answer', revokeObjectURL })
    vi.stubGlobal('Audio', class {
      pause = pause
      play = vi.fn()
      onended?: () => void

      constructor() {
        players.push(this)
      }
    })
    speech.getSettings.mockResolvedValue({ tts: { providerId: 'piper' } })
    speech.synthesize.mockReturnValue({ done: Promise.resolve({ audio: new Blob() }), cancel: vi.fn() })
    await reader.toggle('turn', 'First')
    reader.stop()
    expect(pause).toHaveBeenCalledOnce()
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:answer')

    await reader.toggle('turn', 'Second')
    players[0]!.onended!()
    expect(revokeObjectURL).toHaveBeenCalledOnce()
    expect(reader.speaking.value).toBe('turn')
    players[1]!.onended!()
    expect(reader.speaking.value).toBe('')
  })

  it('ignores cancellation errors from a previous synthesis of the same turn', async () => {
    const reader = useReadAloud()
    const first = Promise.withResolvers<unknown>()
    const cancel = vi.fn()
    speech.getSettings.mockResolvedValue({ tts: { providerId: 'piper' } })
    speech.synthesize.mockReturnValueOnce({ done: first.promise, cancel })
    const stale = reader.toggle('turn', 'First')
    await Promise.resolve()
    reader.stop()
    expect(cancel).toHaveBeenCalledOnce()
    speech.getSettings.mockResolvedValue({ tts: { providerId: 'browser' } })
    await reader.toggle('turn', 'Second')
    first.reject(new Error('Cancelled'))
    await stale
    expect(toast).not.toHaveBeenCalled()
    expect(reader.speaking.value).toBe('turn')
    reader.stop()
  })
})

it('releases a rejected playback URL once and reports the error', async () => {
  const reader = useReadAloud()
  const revokeObjectURL = vi.fn()
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:failure', revokeObjectURL })
  vi.stubGlobal('Audio', class {
    pause = vi.fn()
    play = vi.fn().mockRejectedValue(new Error('blocked'))
  })
  speech.getSettings.mockResolvedValue({ tts: { providerId: 'piper' } })
  speech.synthesize.mockReturnValue({ done: Promise.resolve({ audio: new Blob() }), cancel: vi.fn() })
  await reader.toggle('turn', 'First')
  expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:failure')
  expect(reader.speaking.value).toBe('')
  expect(reader.loading.value).toBe('')
  expect(toast).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ description: 'blocked' }))
})

it('requires a configured voice if browser speech is unavailable', async () => {
  vi.stubGlobal('speechSynthesis', undefined)
  speech.getSettings.mockResolvedValueOnce({ tts: { providerId: '' } })
  const reader = useReadAloud()
  await Promise.resolve()
  expect(reader.available.value).toBe(false)
  speech.getSettings.mockResolvedValueOnce({ tts: { providerId: 'piper' } })
  const local = useReadAloud()
  await vi.waitFor(() => expect(local.available.value).toBe(true))
})
