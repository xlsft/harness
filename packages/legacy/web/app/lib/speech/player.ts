import type { SynthesisHandle } from './types'

/** @returns One independent playback channel that owns its pending synthesis and audio URL. */
export function createSpeechPlayer() {
  let current: { handle: SynthesisHandle, player?: HTMLAudioElement } | undefined

  function stop() {
    const previous = current
    current = undefined
    if (!previous) return
    if (!previous.player) return previous.handle.cancel()
    previous.player.pause()
    if (previous.player.src) URL.revokeObjectURL(previous.player.src)
  }

  async function play(handle: SynthesisHandle, ended: () => void, ready?: () => void) {
    stop()
    const request = { handle }
    current = request
    try {
      const { audio } = await handle.done
      if (current !== request) return
      const player = new Audio()
      current.player = player
      player.src = URL.createObjectURL(audio)
      player.onended = player.onerror = () => {
        if (current !== request) return
        stop()
        ended()
      }
      ready?.()
      await player.play()
    } catch (error) {
      if (current !== request) return
      stop()
      throw error
    }
  }

  return { play, stop }
}
