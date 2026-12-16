import { onScopeDispose, ref } from 'vue'

const CLOCK_TICK_MS = 1000
const now = ref<number>(Date.now())
let timer: ReturnType<typeof setInterval> | undefined
let readers = 0

function tick() {
  now.value = Date.now()
}

/** @returns The shared timestamp in milliseconds, refreshed while at least one view uses it. */
export function useNow() {
  if (typeof window === 'undefined') return now
  if (readers === 0) {
    tick()
    timer = setInterval(tick, CLOCK_TICK_MS)
  }
  readers++
  onScopeDispose(() => {
    readers--
    if (readers) return
    clearInterval(timer)
    timer = undefined
  })
  return now
}
