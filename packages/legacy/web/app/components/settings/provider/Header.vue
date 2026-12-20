<script setup lang="ts">
import type { useProviderCard } from '~/composables/settings/useProviderCard'
import type { PresetView, ProviderView } from '~/lib/providers/types'

defineProps<{
  provider: ProviderView
  preset?: PresetView
  needsKey: boolean
  meta: string
  actions: ReturnType<typeof useProviderCard>['actions']
}>()
</script>

<template>
  <div class="flex flex-col gap-2 px-5 py-3">
    <div class="flex flex-wrap items-center gap-3">
      <label class="mr-auto flex items-center gap-2 text-[13px] text-strong">
        <UiToggle
          v-if="provider.editable"
          :model-value="provider.enabled"
          :label="tt('Enable provider')"
          @update:model-value="actions.toggle"
        />
        {{ provider.enabled ? tt('Enabled') : tt('Disabled') }}
      </label>
      <template v-if="provider.editable">
        <slot />
        <UiButton
          size="md"
          :disabled="actions.testDisabled"
          @click="actions.check"
        >
          {{ actions.testing ? tt('Testing…') : tt('Test connection') }}
        </UiButton>
        <SettingsProviderRemove
          :target="provider.name"
          :action="tt('Disconnect')"
          :warning="provider.scope === 'global' ? tt('This removes the connection and its keys for everyone.') : tt('This removes your connection and its keys.')"
          :remove="actions.disconnect"
        />
      </template>
      <span
        v-else
        class="text-xs text-muted"
      >{{ tt('Managed by an administrator') }}</span>
    </div>
    <p
      v-if="meta"
      class="set-desc break-all"
    >
      {{ meta }}
    </p>
    <p
      v-if="needsKey && !provider.keySet"
      class="text-xs text-warn"
    >
      {{ tt('Add an API key to connect.') }}
    </p>
    <p
      v-if="actions.test"
      role="status"
      class="text-xs"
      :class="actions.test.ok ? 'text-ok' : 'text-bad'"
    >
      {{ actions.test.message }}
    </p>
  </div>
</template>
