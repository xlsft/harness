<script setup lang="ts">
import { isDesktop, openExternal } from '~~/modules/platform/desktop'
import { TIER_LABELS } from '~/lib/session/computer'
import type { ComputerAccessItem } from '~/lib/session/types'

const props = defineProps<{ item: ComputerAccessItem, sessionId: string }>()
const device = useDeviceStore()

const chosen = ref<Set<string>>(new Set(props.item.apps.map(a => a.id)))

const names = computed<string>(() => props.item.apps.map(a => a.name).join(', '))
const summary = computed<string>(() => {
  if (props.item.state === 'cancelled') return `Access to ${names.value} was not answered`
  const approved = props.item.apps.filter(a => props.item.approved.includes(a.id)).map(a => a.name)
  return approved.length ? `Access granted to ${approved.join(', ')}` : `Access to ${names.value} denied`
})

function answer(allow: boolean) {
  return device.respondToComputerAccess(props.sessionId, props.item.id, allow ? [...chosen.value] : [])
}

const desktop = isDesktop()
</script>

<template>
  <TranscriptRequestDevice
    :session-id="sessionId"
    :pending="item.state === 'pending'"
    icon="monitor"
    :title="tt('Let the agent use these apps on this machine?')"
    :summary="summary"
    :summary-class="item.approved.length ? 'text-ok' : 'text-bad'"
    :confirm-label="tt('Allow {0}', [chosen.size === item.apps.length ? '' : 'selected'])"
    :decline-label="tt('Deny')"
    :disabled="chosen.size === 0"
    :answer="answer"
  >
    <span
      v-if="item.reason"
      class="text-toned"
    >{{ item.reason }}</span>
    <label
      v-for="a in item.apps"
      :key="a.id"
      class="flex cursor-pointer items-start gap-2"
    >
      <input
        v-model="chosen"
        type="checkbox"
        class="mt-[3px] accent-(--color-accent)"
        :value="a.id"
      >
      <span class="flex min-w-0 flex-col">
        <span class="flex flex-wrap items-baseline gap-x-2">
          <span class="text-strong">{{ a.name }}</span>
          <span class="text-[11.5px] text-muted">{{ TIER_LABELS[a.tier] }}</span>
        </span>
        <span class="text-[11.5px] text-muted">{{ a.note }}</span>
      </span>
    </label>
    <div
      v-for="p in item.missing"
      :key="p.id"
      class="border border-l-2 border-default border-l-warn px-2.5 py-1.5 text-[12px] text-toned"
    >
      <span class="text-strong">{{ tt('{0} is not allowed yet.', [p.name]) }}</span> {{ p.howToGrant }}
      <button
        v-if="desktop && p.settingsUrl"
        type="button"
        class="ml-1 cursor-pointer text-accent hover:underline"
        @click="openExternal(p.settingsUrl)"
      >
        {{ tt('Open System Settings') }}
      </button>
    </div>
    <span class="text-[11.5px] text-muted">{{ tt('Lasts for this session. You can stop it at any time. Tiers come from your {0} profile, in Settings > Computer use.', [item.profileName || 'security']) }}</span>
  </TranscriptRequestDevice>
</template>
