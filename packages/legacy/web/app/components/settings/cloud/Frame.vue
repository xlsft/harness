<script setup lang="ts">
import { onScopeDispose, ref } from 'vue'
import { useCloudStore } from '~/stores/cloud.store'

const cloud = useCloudStore()
const CLOUD_TABS = [
  { value: 'instances', label: tt('Instances') },
  { value: 'hosts', label: tt('Hosts') }
] as const
const state = ref<{ tab: typeof CLOUD_TABS[number]['value'] }>({ tab: 'instances' })
const stop = cloud.start()
onScopeDispose(stop)
</script>

<template>
  <div
    v-if="cloud.error"
    role="alert"
    class="set-tile mb-4 flex items-center justify-between gap-3 p-4 text-sm text-bad"
  >
    {{ cloud.error }}
    <UiButton
      size="md"
      @click="cloud.retry()"
    >
      {{ tt('Retry') }}
    </UiButton>
  </div>
  <p
    v-else-if="!cloud.connected"
    role="status"
    class="set-desc"
  >
    {{ tt('Loading…') }}
  </p>
  <template v-if="cloud.connected">
    <UiTabs
      v-if="cloud.canManageHosts"
      v-model="state.tab"
      class="mb-4"
      :tabs="CLOUD_TABS"
      :label="tt('Cloud machines')"
    />
    <SettingsCloudHosts v-if="cloud.canManageHosts && state.tab === 'hosts'" />
    <SettingsCloudMachines v-else />
  </template>
</template>
