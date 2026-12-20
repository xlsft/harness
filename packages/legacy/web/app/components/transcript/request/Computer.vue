<script setup lang="ts">
import { useComputerAccess } from '~/composables/transcript/useDeviceRequest'
import { TIER_LABELS } from '~/lib/session/computer'
import type { ComputerAccessItem } from '~/lib/session/types'

const props = defineProps<{ item: ComputerAccessItem, sessionId: string }>()
const { chosen, desktop, decision } = useComputerAccess(props)

const names = computed<string>(() => props.item.apps.map(a => a.name).join(', '))
const summary = computed<string>(() => {
  if (props.item.state === 'cancelled') return tt('Access to {0} was not answered', [names.value])
  const approved = props.item.apps.filter(a => props.item.approved.includes(a.id)).map(a => a.name)
  return approved.length ? tt('Access granted to {0}', [approved.join(', ')]) : tt('Access to {0} denied', [names.value])
})
</script>

<template>
  <TranscriptRequestDevice
    v-slot="{ disabled }"
    :decision="decision"
    icon="monitor"
    :title="tt('Let the agent use these apps on this machine?')"
    :summary="summary"
    :summary-class="item.approved.length ? 'text-ok' : 'text-bad'"
    :confirm-label="chosen.size === item.apps.length ? tt('Allow') : tt('Allow selected')"
    :decline-label="tt('Deny')"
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
        :disabled="disabled"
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
      <AppExternalLink
        v-if="desktop && p.settingsUrl"
        as="button"
        class="ml-1 cursor-pointer text-accent hover:underline"
        :href="p.settingsUrl"
      >
        {{ tt('Open System Settings') }}
      </AppExternalLink>
    </div>
    <span class="text-[11.5px] text-muted">{{ tt('Lasts for this session. You can stop it at any time. Tiers come from your {0} profile, in Settings > Computer use.', [item.profileName || tt('security')]) }}</span>
  </TranscriptRequestDevice>
</template>
