<script setup lang="ts">
import { errorText } from '~/lib/error'
import type { PanelControls } from '~~/modules/ui/components/layout/panel/Panel.vue'
import { useSimulatorStore } from '~/stores/simulator.store'
import { useConnectionStore } from '~/stores/connection.store'
// The iOS Simulator pane (docs/design/demo-recording.md): the simulators of this Mac, boot or shut one down, and the
// booted one streamed as frames. A click on the frame is a tap, a drag a swipe, a long press holds; keys typed while
// the frame has focus go to the device. The client does the input through SimulatorKit, headless, so Simulator.app
// need not be open. Device-local: a session of another machine gets a note instead.
import type { SessionState } from '~/lib/session/types'
import type { SimulatorDeviceVM, SimulatorFrameVM, SimulatorInputVM } from '~~/modules/rpc/runtime/types'

const props = defineProps<{ session: SessionState, controls?: PanelControls }>()
const simulator = useSimulatorStore()
const connection = useConnectionStore()

const available = computed<boolean>(() => !!connection.version && !props.session.meta.remote && simulator.available)
let generation = 0
const devices = ref<SimulatorDeviceVM[]>([])
const unavailable = ref('')
const error = ref('')
const loading = ref(false)
const busy = ref(false)
const udid = ref('')
const frame = ref<SimulatorFrameVM | null>(null)

const device = computed(() => devices.value.find(d => d.udid === udid.value))
const booted = computed(() => device.value?.state === 'Booted')
const options = computed(() => devices.value.map(d => ({ value: d.udid, label: d.name, hint: `${d.runtimeName} · ${d.state}` })))

async function refresh() {
  if (loading.value) return
  if (!available.value) {
    unavailable.value = tt('The iOS Simulator can only be used from the machine that runs this session.')
    return
  }
  const current = generation
  loading.value = true
  error.value = ''
  try {
    const r = await simulator.list()
    if (current !== generation || !r) return
    devices.value = r.devices
    unavailable.value = r.unavailable
    if (!devices.value.some(d => d.udid === udid.value)) udid.value = (devices.value.find(d => d.state === 'Booted') ?? devices.value[0])?.udid ?? ''
    updateStream()
  } catch (e) {
    if (current === generation) error.value = errorText(e)
  } finally {
    if (current === generation) loading.value = false
  }
}

async function act(fn: () => Promise<void> | undefined) {
  if (busy.value || loading.value || !available.value || !udid.value) return
  const current = generation
  busy.value = true
  error.value = ''
  try {
    await fn()
    if (current === generation) await refresh()
  } catch (e) {
    if (current === generation) error.value = errorText(e)
  } finally {
    if (current === generation) busy.value = false
  }
}

const boot = () => act(() => simulator.boot(udid.value))
const shutdown = () => act(() => simulator.shutdown(udid.value))

// The frame stream of the booted device; the previous frame's blob URL is let go when a new one arrives.
let watching: { id: string, controller: AbortController } | undefined
function setFrame(f: SimulatorFrameVM | null) {
  if (frame.value?.url.startsWith('blob:')) URL.revokeObjectURL(frame.value.url)
  frame.value = f
}
function stopWatching() {
  watching?.controller.abort()
  watching = undefined
  clearTimeout(flushTimer)
  pending = ''
  press = null
  setFrame(null)
}
function updateStream() {
  const id = available.value && !unavailable.value && booted.value ? udid.value : undefined
  if (id === watching?.id) return
  stopWatching()
  if (!id) return
  const controller = new AbortController()
  watching = { id, controller }
  simulator.subscribe(id, (f) => {
    if (!controller.signal.aborted) setFrame(f)
    else if (f.url.startsWith('blob:')) URL.revokeObjectURL(f.url)
  }, controller.signal).catch((e) => {
    if (!controller.signal.aborted) error.value = errorText(e)
  }).finally(() => {
    if (!controller.signal.aborted) stopWatching()
  })
}

// The agent's latest action on this device, shown for a few seconds.
const now = ref(Date.now())
const tick = setInterval(() => (now.value = Date.now()), 1000)
onBeforeUnmount(() => clearInterval(tick))
const activity = computed(() => {
  const a = props.session.simulatorActivity
  return a && a.udid === udid.value && now.value - a.at < 4000 ? a.action : ''
})

async function send(input: SimulatorInputVM) {
  if (!available.value || !booted.value || unavailable.value) return
  const current = generation
  const stream = watching
  const id = udid.value
  try {
    await simulator.send(id, input)
  } catch (e) {
    if (current === generation && id === udid.value && stream === watching) error.value = errorText(e)
  }
}

// Pointer → tap, long press or swipe, as fractions of the frame.
const img = ref<HTMLImageElement | null>(null)
let press: { x: number, y: number, t: number, px: number, py: number } | null = null
function fraction(e: PointerEvent) {
  const r = img.value!.getBoundingClientRect()
  return { x: Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1), y: Math.min(Math.max((e.clientY - r.top) / r.height, 0), 1) }
}
function onDown(e: PointerEvent) {
  if (e.button !== 0 || !img.value) return
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  const p = fraction(e)
  press = { ...p, t: performance.now(), px: e.clientX, py: e.clientY }
}
function onUp(e: PointerEvent) {
  if (!press || !img.value) return
  const start = press
  press = null
  const held = Math.round(performance.now() - start.t)
  const end = fraction(e)
  if (Math.hypot(e.clientX - start.px, e.clientY - start.py) < 6) {
    send({ kind: 'tap', x: start.x, y: start.y, durationMs: held > 500 ? held : 0 })
  } else {
    send({ kind: 'swipe', fromX: start.x, fromY: start.y, toX: end.x, toY: end.y, durationMs: Math.min(Math.max(held, 100), 2000) })
  }
}

// Keys while the frame has focus: characters are batched into one text input, named keys and shortcuts go as keys.
const NAMED: Record<string, string> = {
  Enter: 'return', Backspace: 'delete', Delete: 'forward_delete', Tab: 'tab', Escape: 'escape',
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Home: 'home', End: 'end', PageUp: 'page_up', PageDown: 'page_down'
}
let pending = ''
let flushTimer: ReturnType<typeof setTimeout> | undefined
function flush() {
  clearTimeout(flushTimer)
  if (pending) send({ kind: 'text', text: pending })
  pending = ''
}
function onKey(e: KeyboardEvent) {
  if (!watching || e.isComposing) return
  const mods = [e.ctrlKey && 'ctrl', e.altKey && 'alt', e.metaKey && 'cmd'].filter(Boolean) as string[]
  if (NAMED[e.key] || mods.length) {
    const key = NAMED[e.key] ?? (e.key.length === 1 ? e.key.toLowerCase() : '')
    if (!key) return
    e.preventDefault()
    flush()
    send({ kind: 'keys', keys: [...mods, ...(e.shiftKey && mods.length ? ['shift'] : []), key].join('+') })
    return
  }
  if (e.key.length !== 1) return
  e.preventDefault()
  pending += e.key
  clearTimeout(flushTimer)
  flushTimer = setTimeout(flush, 150)
}
watch(udid, updateStream, { flush: 'sync' })
watch([() => props.session.meta.id, () => connection.version, available], () => {
  generation++
  stopWatching()
  devices.value = []
  udid.value = ''
  busy.value = false
  loading.value = false
  unavailable.value = ''
  error.value = ''
  void refresh()
}, { immediate: true, flush: 'sync' })
onBeforeUnmount(() => {
  generation++
  stopWatching()
})
</script>

<template>
  <UiPanel
    :label="tt('iOS Simulator')"
    :controls="controls"
    :title="tt('iOS Simulator')"
  >
    <template #actions>
      <UiIconButton
        :size="30"
        icon="reload"
        :label="tt('Refresh')"
        :disabled="busy || loading || !available"
        @click="refresh"
      />
    </template>
    <div
      v-if="!unavailable && devices.length"
      class="flex h-[44px] shrink-0 items-center gap-2 border-b border-line px-2"
    >
      <UiSelect
        v-model="udid"
        :options="options"
        :disabled="busy || loading"
        :aria-label="tt('Device')"
        class="min-w-0 flex-1"
      />
      <UiButton
        v-if="!booted"
        :disabled="busy || loading || !udid"
        @click="boot"
      >
        {{ busy ? tt('Booting…') : tt('Boot') }}
      </UiButton>
      <template v-else>
        <UiIconButton
          :size="30"
          icon="dot"
          :label="tt('Home')"
          @click="send({ kind: 'button', button: 'home' })"
        />
        <UiIconButton
          :size="30"
          icon="lock"
          :label="tt('Lock')"
          @click="send({ kind: 'button', button: 'lock' })"
        />
        <UiButton
          :disabled="busy || loading"
          @click="shutdown"
        >
          {{ tt('Shut down') }}
        </UiButton>
      </template>
    </div>
    <UiNotice
      v-if="error"
      variant="error"
      appearance="bar"
    >
      {{ error }}
    </UiNotice>
    <div class="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-3">
      <span
        v-if="unavailable"
        class="max-w-[360px] text-center text-[12.5px] text-muted"
      >{{ unavailable }}</span>
      <UiLoader
        v-else-if="loading && !devices.length"
        variant="inline"
      />
      <span
        v-else-if="!devices.length"
        class="text-center text-[12.5px] text-muted"
      >{{ tt('No simulators on this Mac. Add one in Xcode > Window > Devices and Simulators.') }}</span>
      <span
        v-else-if="!booted"
        class="text-center text-[12.5px] text-muted"
      >{{ tt('Boot the device to see its screen.') }}</span>
      <UiLoader
        v-else-if="!frame"
        variant="inline"
      />
      <div
        v-else
        tabindex="0"
        :aria-label="tt('Simulator screen: click to tap, drag to swipe, type to send keys')"
        class="flex h-full w-full cursor-pointer items-center justify-center outline-none focus-visible:outline-1 focus-visible:outline-accent"
        @pointerdown="onDown"
        @pointerup="onUp"
        @keydown="onKey"
      >
        <img
          ref="img"
          :src="frame.url"
          :width="frame.width"
          :height="frame.height"
          alt=""
          draggable="false"
          class="h-auto max-h-full w-auto max-w-full select-none"
        >
      </div>
      <span
        v-if="activity"
        role="status"
        class="absolute top-3 left-3 border border-l-2 border-default border-l-accent bg-surface px-2 py-1 text-[11.5px] text-toned"
      >{{ tt('Agent: {0}', [activity]) }}</span>
    </div>
  </UiPanel>
</template>
