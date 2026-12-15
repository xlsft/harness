<script setup lang="ts">
import { useSessionSimulator } from '~/composables/useSessionSimulator'
import type { SessionState } from '~/lib/session/types'
import type { PanelControls, UiSelectOption } from '~~/modules/ui/types'

const props = defineProps<{ session: SessionState, controls?: PanelControls }>()

const img = ref<HTMLImageElement | null>(null)
let press: { x: number, y: number, t: number, px: number, py: number } | undefined
let text = ''
let flushTimer: ReturnType<typeof setTimeout> | undefined

function clearInput() {
  clearTimeout(flushTimer)
  text = ''
  press = undefined
}

const {
  available, pending, booted, state, devices, udid, frame, refresh, power, send
} = useSessionSimulator(() => props.session, clearInput)

const options = computed<UiSelectOption[]>(() => devices.value.map(device => ({
  value: device.udid,
  label: device.name,
  hint: `${device.runtimeName} · ${device.state}`
})))

// The agent's latest action on this device, shown for a few seconds.
const now = ref(Date.now())
const tick = setInterval(() => (now.value = Date.now()), 1000)
onBeforeUnmount(() => clearInterval(tick))
const activity = computed(() => {
  const a = props.session.simulatorActivity
  return a && a.udid === udid.value && now.value - a.at < 4000 ? a.action : ''
})

// Pointer → tap, long press or swipe, as fractions of the frame.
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
  press = undefined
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
function flush() {
  clearTimeout(flushTimer)
  if (text) void send({ kind: 'text', text })
  text = ''
}
function onKey(e: KeyboardEvent) {
  if (!frame.value || e.isComposing) return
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
  text += e.key
  clearTimeout(flushTimer)
  flushTimer = setTimeout(flush, 150)
}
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
        :disabled="pending || !available"
        @click="refresh"
      />
    </template>
    <div
      v-if="!state.unavailable && devices.length"
      class="flex h-[44px] shrink-0 items-center gap-2 border-b border-line px-2"
    >
      <UiSelect
        v-model="udid"
        :options="options"
        :disabled="pending"
        :aria-label="tt('Device')"
        class="min-w-0 flex-1"
      />
      <UiButton
        v-if="!booted"
        :disabled="pending || !udid"
        @click="power('boot')"
      >
        {{ state.busy ? tt('Booting…') : tt('Boot') }}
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
          :disabled="pending"
          @click="power('shutdown')"
        >
          {{ tt('Shut down') }}
        </UiButton>
      </template>
    </div>
    <UiNotice
      v-if="state.error"
      variant="error"
      appearance="bar"
    >
      {{ state.error }}
    </UiNotice>
    <div class="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-3">
      <span
        v-if="state.unavailable"
        class="max-w-[360px] text-center text-[12.5px] text-muted"
      >{{ state.unavailable }}</span>
      <UiLoader
        v-else-if="state.loading && !devices.length"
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
