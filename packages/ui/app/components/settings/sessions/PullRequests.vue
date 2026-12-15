<script setup lang="ts">
import { usePreferenceFields } from '~/composables/settings/usePreferenceFields'

const { form, loaded, pending, save, error } = usePreferenceFields({
  prMonitorWakesPerHour: 30,
  contribution: true
})
</script>

<template>
  <UiSettingsSection
    class="mt-6"
    :title="tt('Contribution')"
    :description="tt('Saved to your account on the server, so it applies on every machine.')"
  >
    <UiSettingsRow
      :label="tt('Commit attribution')"
      :description="tt('End agent commits with Co-Authored-By: <model display name> via xlsft\'s harness <dev@xlsft.com>. Off keeps only the repository\'s own attribution policy.')"
    >
      <UiToggle
        :model-value="form.contribution"
        :disabled="!loaded || pending.has('contribution')"
        :aria-label="tt('Commit attribution')"
        @update:model-value="save('contribution', $event)"
      />
    </UiSettingsRow>
  </UiSettingsSection>

  <UiSettingsSection
    class="mt-6"
    :title="tt('Pull requests')"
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
      for="pr-wakes-per-hour"
      :label="tt('Auto-fix wakes per hour')"
      :description="tt('How many times per hour a watched pull request may wake a session, from 1 to 240. What is over the limit waits.')"
    >
      <UiInput
        id="pr-wakes-per-hour"
        :model-value="String(form.prMonitorWakesPerHour)"
        type="number"
        min="1"
        max="240"
        step="1"
        class="w-20"
        :disabled="!loaded || pending.has('prMonitorWakesPerHour')"
        @change="save('prMonitorWakesPerHour', Number(($event.target as HTMLInputElement).value))"
      />
    </UiSettingsRow>
  </UiSettingsSection>
</template>
