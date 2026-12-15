<script setup lang="ts">
import { useNow } from '~/composables/platform/useNow'
import { useSessionSimulator } from '~/composables/simulator/useSessionSimulator'
import type { SessionState } from '~/lib/session/types'
import type { PanelControls, UiSelectOption } from '~~/modules/ui/types'

const props = defineProps<{ session: SessionState, controls?: PanelControls }>()

const {
  available, pending, booted, state, devices, udid, frame, refresh, power, input, img
} = useSessionSimulator(() => props.session)

const options = computed<UiSelectOption[]>(() => devices.value.map(device => ({
  value: device.udid,
  label: device.name,
  hint: `${device.runtimeName} · ${device.state}`
})))

const SIMULATOR_ACTIVITY_MS = 4000
const now = useNow()
const activity = computed<string>(() => {
  const latest = props.session.simulatorActivity
  return latest?.udid === udid.value && now.value - latest.at < SIMULATOR_ACTIVITY_MS ? latest.action : ''
})
</script>

<template>
  <UiPanel
    :label="tt('iOS Simulator')"
    :controls="controls"
    :title="tt('iOS Simulator')"
    :refresh="{ label: tt('Refresh'), disabled: pending || !available }"
    @refresh="refresh"
  >
    <template
      v-if="!state.unavailable && devices.length"
      #toolbar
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
          @click="input.button('home')"
        />
        <UiIconButton
          :size="30"
          icon="lock"
          :label="tt('Lock')"
          @click="input.button('lock')"
        />
        <UiButton
          :disabled="pending"
          @click="power('shutdown')"
        >
          {{ tt('Shut down') }}
        </UiButton>
      </template>
    </template>
    <UiNotice
      v-if="state.error"
      variant="error"
      appearance="bar"
    >
      {{ state.error }}
    </UiNotice>
    <div class="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-3">
      <UiEmpty
        v-if="state.unavailable"
        variant="panel"
        tone="muted"
        :title="state.unavailable"
        class="max-w-sm self-stretch"
      />
      <UiLoader
        v-else-if="state.loading && !devices.length"
        variant="inline"
      />
      <UiEmpty
        v-else-if="!devices.length || !booted"
        variant="panel"
        tone="muted"
        :title="devices.length ? tt('Boot the device to see its screen.') : tt('No simulators on this Mac. Add one in Xcode > Window > Devices and Simulators.')"
        class="self-stretch"
      />
      <UiLoader
        v-else-if="!frame"
        variant="inline"
      />
      <div
        v-else
        tabindex="0"
        :aria-label="tt('Simulator screen: click to tap, drag to swipe, type to send keys')"
        class="flex h-full w-full cursor-pointer items-center justify-center outline-none focus-visible:outline-1 focus-visible:outline-accent"
        @pointerdown="input.down"
        @pointerup="input.up"
        @pointercancel="input.cancel"
        @lostpointercapture="input.cancel"
        @keydown="input.key"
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
