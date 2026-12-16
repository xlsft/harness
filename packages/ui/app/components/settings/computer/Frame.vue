<script setup lang="ts">
import { useConnectionStore } from '~/stores/connection.store'

const connection = useConnectionStore()
</script>

<template>
  <SettingsComputerChrome class="mb-6" />
  <SettingsComputerProfile :key="connection.version" />
</template>
