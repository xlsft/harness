// The client's notification sounds (public/sounds): short motifs in one voice, one for each kind of news. Web Audio
// rather than <audio>, so the buffers are decoded once, sounds can overlap and the level is ours. Browsers keep audio
// locked until the user has interacted with the page once, so primeSounds decodes everything on the first gesture.
export type SoundName = 'done' | 'question' | 'warning' | 'error'

const FILES: Record<SoundName, string> = {
  done: '/sounds/notify-done.mp3',
  question: '/sounds/notify-question.mp3',
  warning: '/sounds/notify-warning.mp3',
  error: '/sounds/notify-error.mp3'
}

// The files are normalised to −25.8 LUFS with peaks near −12 dB; this level sits under a call or a video.
const VOLUME = 0.5

let ctx: AudioContext | null = null
let primed = false
const buffers = new Map<SoundName, Promise<AudioBuffer | null>>()

function audio(): AudioContext | null {
  if (!import.meta.client) return null
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  ctx ??= new Ctor()
  if (ctx.state === 'suspended') void ctx.resume()
  return ctx
}

function load(c: AudioContext, name: SoundName): Promise<AudioBuffer | null> {
  let p = buffers.get(name)
  if (!p) {
    p = fetch(FILES[name])
      .then(r => (r.ok ? r.arrayBuffer() : null))
      .then(b => (b ? c.decodeAudioData(b) : null))
      .catch(() => null)
    buffers.set(name, p)
  }
  return p
}

/**
 * Decodes the sounds on the first user gesture, which is what lets WebKit play them at all. Call once, at startup:
 * until then the page has no gesture and a sound that arrives would be dropped.
 */
export function primeSounds() {
  if (primed || !import.meta.client) return
  primed = true
  const wake = () => {
    window.removeEventListener('pointerdown', wake)
    window.removeEventListener('keydown', wake)
    const c = audio()
    if (!c) return
    for (const name of Object.keys(FILES) as SoundName[]) void load(c, name)
  }
  window.addEventListener('pointerdown', wake, { passive: true })
  window.addEventListener('keydown', wake)
}

/** Plays a notification sound. Nothing happens without Web Audio, before the first gesture, or if a file fails to load. */
export function playSound(name: SoundName) {
  const c = audio()
  if (!c) return
  void load(c, name).then((b) => {
    if (!b || !ctx) return
    const src = ctx.createBufferSource()
    src.buffer = b
    const gain = ctx.createGain()
    gain.gain.value = VOLUME
    src.connect(gain).connect(ctx.destination)
    src.start()
  })
}
