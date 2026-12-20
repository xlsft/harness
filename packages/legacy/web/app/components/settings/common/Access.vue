<script setup lang="ts">
import type { AccessMember } from '~/lib/settings/access'

defineProps<{
  users: readonly AccessMember[]
  groups: readonly AccessMember[]
  description?: string
  disabled?: boolean
}>()

const userIds = defineModel<string[]>('userIds', { required: true })
const groupIds = defineModel<string[]>('groupIds', { required: true })
</script>

<template>
  <fieldset
    class="set-tile min-w-0 p-4"
    :disabled="disabled"
  >
    <legend class="sr-only">
      {{ tt('Access') }}
    </legend>
    <h3 class="mb-3 font-medium text-strong">
      {{ tt('Access') }}
    </h3>
    <div class="grid grid-cols-2 gap-4">
      <SettingsCommonAccessPicker
        v-model="userIds"
        :label="tt('Users')"
        :members="users"
      />
      <SettingsCommonAccessPicker
        v-model="groupIds"
        :label="tt('Groups')"
        :members="groups"
      />
    </div>
    <p
      v-if="description"
      class="set-desc mt-3"
    >
      {{ description }}
    </p>
  </fieldset>
</template>
