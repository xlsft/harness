<script setup lang="ts">
import type { ManagedPolicyView } from '~~/modules/rpc/runtime/types'

defineProps<{ managed?: ManagedPolicyView, serverOnly?: boolean }>()

const session = useSessionStore()
const { prefs, save } = useSessionDefaults()
</script>

<template>
  <UiSettingsSection
    v-if="managed?.active"
    :title="tt('Set by your administrator')"
    :description="tt('This comes first. Nothing here or in a project\'s settings can change it.')"
    class="mb-6"
  >
    <SettingsPolicyNotice :policy="managed" />
  </UiSettingsSection>
  <SettingsSessionsModes v-if="!serverOnly" />
  <UiSettingsSection
    v-if="!serverOnly"
    :title="tt('New sessions')"
    :description="tt('Choose how each session starts. Changes you make when starting a session also update these defaults.')"
  >
    <div class="set-grid">
      <UiSettingsToggle
        :model-value="prefs.worktree ?? false"
        :label="tt('Worktree')"
        :description="tt('Start on a new branch in a separate Git worktree. Your current folder stays intact.')"
        :toggle-label="tt('Worktree by default')"
        @update:model-value="save('worktree', $event)"
      />
      <UiSettingsToggle
        :model-value="session.deviceSettings.notifications"
        :label="tt('Notifications')"
        :description="tt('Tell this device when a session finishes or needs you. Not synced.')"
        @update:model-value="session.quietly(session.updateDeviceSettings({ notifications: $event }))"
      />
    </div>
  </UiSettingsSection>
  <SettingsSessionsCompaction />
  <SettingsSessionsTools v-if="!serverOnly" />
  <SettingsSessionsPullRequests v-if="!serverOnly" />
  <SettingsSessionsAgents v-if="!serverOnly" />
</template>
