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
    <UiSettingsToggle
      :label="tt('Commit attribution')"
      :description="tt('End agent commits with Co-Authored-By: <model display name> via xlsft\'s harness <dev@xlsft.com>. Off keeps only the repository\'s own attribution policy.')"
      :model-value="form.contribution"
      :disabled="!loaded || pending.has('contribution')"
      @update:model-value="save('contribution', $event)"
    />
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
      :description="tt('Allow 1–240 wake-ups per watched pull request each hour. Extra requests wait.')"
    >
      <UiInput
        id="pr-wakes-per-hour"
        :model-value="String(form.prMonitorWakesPerHour)"
        type="number"
        min="1"
        max="240"
        step="1"
        size="regular"
        class="w-28 shrink-0 tabular-nums"
        :disabled="!loaded || pending.has('prMonitorWakesPerHour')"
        @change="save('prMonitorWakesPerHour', Number(($event.target as HTMLInputElement).value))"
      />
    </UiSettingsRow>
  </UiSettingsSection>
</template>
