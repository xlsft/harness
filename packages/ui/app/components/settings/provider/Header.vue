<script setup lang="ts">
import type { useProviderCard } from '~/composables/settings/useProviderCard'
import type { PresetView, ProviderView } from '~/lib/providers/types'

const props = defineProps<{
  provider: ProviderView
  preset?: PresetView
  needsKey: boolean
  meta: string
  actions: ReturnType<typeof useProviderCard>['actions']
}>()

const scopeLabel = computed<string>(() => props.provider.scope === 'global' ? tt('Everyone') : tt('Only you'))
const dot = computed<string>(() => {
  const { provider, actions, needsKey } = props
  if (!provider.enabled) return 'bg-graphite-400'
  if (actions.test) return actions.test.ok ? 'bg-ok' : 'bg-bad'
  return needsKey && !provider.keySet ? 'bg-warn' : 'bg-ok'
})
</script>

<template>
  <div class="flex flex-wrap items-center gap-x-3 gap-y-2 py-2 pr-3 pl-[52px] text-[12px] max-sm:pl-3">
    <span class="flex min-w-[200px] flex-1 flex-col gap-0.5">
      <span class="flex items-center gap-2 text-strong">
        <span
          class="size-1.5 shrink-0"
          :class="dot"
        />
        <span class="truncate">{{ preset ? scopeLabel : provider.name }}</span>
        <span
          v-if="!preset"
          class="border border-default px-1 text-[10.5px] text-muted"
        >{{ scopeLabel }}</span>
        <span
          v-if="!provider.enabled"
          class="border border-default px-1 text-[10.5px] text-dimmed"
        >{{ tt('off') }}</span>
      </span>
      <span
        v-if="meta"
        class="truncate text-[11.5px] text-muted"
      >{{ meta }}</span>
      <span
        v-if="actions.test"
        role="status"
        class="text-[11.5px]"
        :class="actions.test.ok ? 'text-ok' : 'text-bad'"
      >{{ actions.test.message }}</span>
    </span>
    <div
      v-if="provider.editable"
      class="flex flex-wrap gap-1.5"
    >
      <UiButton
        size="sm"
        :disabled="actions.testing"
        @click="actions.check"
      >
        {{ actions.testing ? tt('Testing…') : tt('Test') }}
      </UiButton>
      <slot />
      <UiButton
        size="sm"
        @click="actions.toggle"
      >
        {{ provider.enabled ? tt('Disable') : tt('Enable') }}
      </UiButton>
      <UiButton
        size="sm"
        tone="danger"
        @click="actions.disconnect"
      >
        {{ actions.confirming ? tt('Confirm') : tt('Disconnect') }}
      </UiButton>
    </div>
    <span
      v-else
      class="text-[11.5px] text-dimmed"
    >{{ tt('managed by admins') }}</span>
  </div>
</template>
