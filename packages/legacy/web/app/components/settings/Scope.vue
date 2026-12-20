<script setup lang="ts">
import { ref } from 'vue'
import { Scope } from '~/gen/harness/common/v1/scope_pb'

defineProps<{ label: string, editable: boolean, serverOnly?: boolean }>()
const state = ref<{ scope: 'personal' | 'server' }>({ scope: 'personal' })
const SETTINGS_SCOPES = [
  { value: 'personal', label: tt('Personal') },
  { value: 'server', label: tt('Server') }
] as const
</script>

<template>
  <UiTabs
    v-if="editable && !serverOnly"
    v-model="state.scope"
    class="mb-4"
    :tabs="SETTINGS_SCOPES"
    :label="label"
  />
  <slot
    v-if="editable && (serverOnly || state.scope === 'server')"
    :scope="Scope.ORG"
    :server="true"
  />
  <slot
    v-else-if="!serverOnly"
    :scope="Scope.USER"
    :server="false"
  />
</template>
