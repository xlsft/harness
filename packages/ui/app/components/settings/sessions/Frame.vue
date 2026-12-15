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
  <template v-if="managed?.active">
    <h2 class="set-h">
      {{ tt('Set by your administrator') }}
    </h2>
    <p class="set-sub">
      {{ tt('This comes first. Nothing here or in a project\'s settings can change it.') }}
    </p>
    <SettingsPolicyNotice
      :policy="managed"
      class="mb-6"
    />
  </template>
  <SettingsSessionsModes />
  <h2 class="set-h">
    {{ tt('New sessions') }}
  </h2>
  <p class="set-sub">
    {{ tt('What the new-session screen starts with. Changing a chip there updates these too.') }}
  </p>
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
  <SettingsSessionsCompaction />
  <SettingsSessionsLanguage />
  <SettingsSessionsEditor />
  <SettingsSessionsPullRequests />
  <SettingsSessionsAgents />
</template>
