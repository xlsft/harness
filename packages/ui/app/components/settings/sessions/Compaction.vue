<script setup lang="ts">
import { usePreferenceFields } from '~/composables/settings/usePreferenceFields'

const AUTO_COMPACT_OPTIONS = [95, 75, 50, 25].map(n => ({ value: String(n), label: n === 95 ? tt('95% (default)') : `${n}%` }))
const { form, loaded, pending, save, error, policy } = usePreferenceFields({
  compactIdleSessions: true,
  autoCompactPct: 95,
  deferBuiltinTools: true
})
const deferForced = computed(() => policy.value?.deferBuiltinTools ?? null)
</script>

<template>
  <UiSettingsSection
    class="mt-6"
    :title="tt('Context')"
    :description="tt('Saved to your account on the server, so it applies on every machine.')"
  >
    <UiNotice
      v-if="error"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ error }}
    </UiNotice>
    <UiSettingsRow
      :label="tt('Auto-compact threshold')"
      :description="tt('Automatically compact at this share of the model\'s context window. Applies to sessions opened from then on, including their subagents.')"
    >
      <div class="w-[200px]">
        <UiSelect
          :model-value="String(form.autoCompactPct)"
          :options="AUTO_COMPACT_OPTIONS"
          :aria-label="tt('Auto-compact threshold')"
          :disabled="!loaded || pending.has('autoCompactPct')"
          @update:model-value="save('autoCompactPct', Number($event))"
        />
      </div>
    </UiSettingsRow>
    <UiSettingsToggle
      :label="tt('Compact idle sessions')"
      :description="tt('After 30 minutes without activity, sessions above half their context window are compacted in the background.')"
      :model-value="form.compactIdleSessions"
      :disabled="!loaded || pending.has('compactIdleSessions')"
      @update:model-value="save('compactIdleSessions', $event)"
    />
    <UiSettingsToggle
      :label="tt('Load rarely used tools on demand')"
      :model-value="deferForced ?? form.deferBuiltinTools"
      :disabled="!loaded || deferForced !== null || pending.has('deferBuiltinTools')"
      @update:model-value="deferForced === null && save('deferBuiltinTools', $event)"
    >
      <template #description>
        {{ tt('Browser, computer use, pull request, schedule and other specialised tools are listed by name only, and the agent loads one when it needs it. Every request is smaller and cheaper; the first use of such a tool takes one more step. Applies to new sessions.') }}
        <span
          v-if="deferForced !== null"
          class="set-desc"
        >{{ tt('Set by your administrator') }}</span>
      </template>
    </UiSettingsToggle>
  </UiSettingsSection>
</template>
