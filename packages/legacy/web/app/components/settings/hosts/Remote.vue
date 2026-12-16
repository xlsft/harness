<script setup lang="ts">
import RemoteControls from './RemoteControls.vue'

const connection = useConnectionStore()
</script>

<template>
  <UiSettingsSection
    :title="tt('Remote starts')"
    :description="tt('Start sessions on this machine from your phone or a chat app. Only you can, and only in folders you have worked in here.')"
  >
    <RemoteControls :key="connection.version" />
  </UiSettingsSection>
</template>
