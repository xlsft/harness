// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import { useDictation } from '~/composables/speech/useDictation'

const speech = vi.hoisted(() => ({
  getSettings: vi.fn(),
  listProviders: vi.fn(),
  transcribe: vi.fn()
}))
vi.mock('~/stores/speech.store', () => ({ useSpeechStore: () => speech }))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

function setup() {
  const tracks = [{ stop: vi.fn() }, { stop: vi.fn() }]
  const permission = Promise.withResolvers<{ getTracks: () => typeof tracks }>()
  const grant = () => permission.resolve({ getTracks: () => tracks })
  const getUserMedia = vi.fn(() => permission.promise)
  const open = vi.fn()
  const close = vi.fn(async () => {})
  let stopped: () => void
  speech.getSettings.mockResolvedValue({ stt: { providerId: 'voice' } })
  speech.listProviders.mockResolvedValue({ providers: [{ id: 'voice', available: true, inputMimeTypes: ['audio/webm'] }] })
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })
  vi.stubGlobal('AudioContext', class {
    constructor() { open() }
    createMediaStreamSource() { return { connect: vi.fn() } }
    createAnalyser() { return { getByteTimeDomainData: vi.fn() } }
    close = close
  })
  vi.stubGlobal('MediaRecorder', class {
    static isTypeSupported() { return true }
    state = 'recording'
    onstop!: () => void
    start() { this.state = 'recording' }
    stop() {
      this.state = 'inactive'
      stopped = this.onstop
    }
  })
  let voice!: ReturnType<typeof useDictation>
  const wrapper = mount({
    setup() {
      voice = useDictation()
      return () => null
    }
  })
  onTestFinished(() => wrapper.unmount())
  return { voice, wrapper, getUserMedia, grant, open, close, tracks, finish: () => stopped() }
}

it('does not request microphone permission after leaving during provider lookup', async () => {
  const { voice, wrapper, getUserMedia, grant } = setup()
  const pending = voice.start()
  wrapper.unmount()
  grant()
  await pending
  expect(getUserMedia).not.toHaveBeenCalled()
})

it('stops every late microphone track before creating an audio context', async () => {
  const { voice, wrapper, getUserMedia, grant, open, tracks } = setup()
  const pending = voice.start()
  await flushPromises()
  expect(getUserMedia).toHaveBeenCalledOnce()
  wrapper.unmount()
  grant()
  await pending
  expect(open).not.toHaveBeenCalled()
  for (const track of tracks) expect(track.stop).toHaveBeenCalledOnce()
  expect(voice.state.value).toBe('idle')
})

it.each([true, false])('releases audio once and transcribes only a live recording when unmounted = %s', async (leave) => {
  const { voice, wrapper, grant, close, tracks, finish } = setup()
  speech.transcribe.mockResolvedValue({ text: ' spoken ' })
  grant()
  await voice.start()
  expect(voice.state.value).toBe('recording')
  const result = voice.stop(true)
  if (leave) wrapper.unmount()
  finish()
  expect(await result).toBe(leave ? '' : 'spoken')
  expect(speech.transcribe).toHaveBeenCalledTimes(leave ? 0 : 1)
  for (const track of tracks) expect(track.stop).toHaveBeenCalledOnce()
  expect(close).toHaveBeenCalledOnce()
})

it('discards text returned by an already running transcription after unmount', async () => {
  const { voice, wrapper, grant, finish } = setup()
  const pending = Promise.withResolvers<{ text: string }>()
  speech.transcribe.mockReturnValueOnce(pending.promise)
  grant()
  await voice.start()
  const result = voice.stop(true)
  finish()
  await flushPromises()
  expect(speech.transcribe).toHaveBeenCalledOnce()
  wrapper.unmount()
  pending.resolve({ text: 'late' })
  expect(await result).toBe('')
})

it('collects the transcript when browser recognition ends before the stop button is pressed', async () => {
  speech.getSettings.mockResolvedValue({ stt: { providerId: 'browser' } })
  speech.listProviders.mockResolvedValue({ providers: [] })
  const stop = vi.fn()
  let finish!: () => void
  vi.stubGlobal('SpeechRecognition', class {
    onend!: () => void
    onresult!: (event: { results: { transcript: string }[][] }) => void
    stop = stop
    start() {
      finish = () => {
        this.onresult({ results: [[{ transcript: 'spoken' }]] })
        this.onend()
      }
    }
  })
  let voice!: ReturnType<typeof useDictation>
  let result: Promise<string> | undefined
  const wrapper = mount({
    setup() {
      voice = useDictation(() => {
        result = voice.stop(true)
      })
      return () => null
    }
  })
  onTestFinished(() => wrapper.unmount())
  await voice.start()
  finish()
  expect(await result).toBe('spoken')
  expect(stop).not.toHaveBeenCalled()
  expect(voice.state.value).toBe('idle')
})
