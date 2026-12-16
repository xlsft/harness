<script setup lang="ts">
import RemoteControls from './RemoteControls.vue'

const connection = useConnectionStore()
</script>

<template>
  <UiSettingsSection
    :title="tt('Remote starts')"
    :description="tt('Start a session on this computer from your phone or chat app. Only you can start it, in a folder you have used here.')"
  >
    <RemoteControls :key="connection.version" />
  </UiSettingsSection>
</template>
