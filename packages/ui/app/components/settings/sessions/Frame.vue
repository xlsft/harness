<script setup lang="ts">
import type { ManagedPolicyView } from '~~/modules/rpc/runtime/types'

defineProps<{ managed?: ManagedPolicyView }>()

const session = useSessionStore()
const { prefs, save } = useSessionDefaults()

const worktree = computed<boolean>({
  get: () => prefs.value.worktree ?? false,
  set: value => save('worktree', value)
})
const notifications = computed<boolean>({
  get: () => session.deviceSettings.notifications,
  set: value => session.quietly(session.updateDeviceSettings({ notifications: value }))
})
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
  <SettingsSessionsModes />
  <UiSettingsSection
    :title="tt('New sessions')"
    :description="tt('What the new-session screen starts with. Changing a chip there updates these too.')"
  >
    <UiSettingsRow
      :label="tt('Worktree')"
      :description="tt('Each new session works on its own copy of the repository, on a new branch, so your folder stays as it is. (It uses a git worktree.)')"
    >
      <UiToggle
        v-model="worktree"
        :label="tt('Worktree by default')"
      />
    </UiSettingsRow>
    <UiSettingsRow
      :label="tt('Notifications')"
      :description="tt('Tell this device when a session finishes or needs you. Not synced.')"
    >
      <UiToggle
        v-model="notifications"
        :label="tt('Notifications')"
      />
    </UiSettingsRow>
  </UiSettingsSection>
  <SettingsSessionsCompaction />
  <SettingsSessionsTools />
  <SettingsSessionsPullRequests />
  <SettingsSessionsAgents />
</template>
