<script setup lang="ts">
// Group to role rules, the same for LDAP, identity providers and SCIM: first match wins, no match means a plain user.
import type { RoleMapping } from '~/lib/enterprise/types'
import type { UserRole } from '~/lib/users/types'

const props = defineProps<{ modelValue: RoleMapping[], placeholder?: string, readonly?: boolean, hideAdd?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [RoleMapping[]] }>()

const roles = useRoles()
const ROLES = roles.options

function set(i: number, patch: Partial<RoleMapping>) {
  emit('update:modelValue', props.modelValue.map((m, j) => j === i ? { ...m, ...patch } : m))
}
function move(i: number, by: number) {
  const list = [...props.modelValue]
  const [m] = list.splice(i, 1)
  list.splice(i + by, 0, m!)
  emit('update:modelValue', list)
}
function remove(i: number) {
  emit('update:modelValue', props.modelValue.filter((_, j) => j !== i))
}
function add() {
  emit('update:modelValue', [...props.modelValue, { group: '', role: 'user' }])
}
</script>

<template>
  <div class="flex w-full flex-col gap-1.5">
    <div
      v-for="(m, i) in modelValue"
      :key="i"
      class="set-tile grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] items-center gap-2 p-3 max-sm:grid-cols-1"
    >
      <UiInput
        size="regular"
        :model-value="m.group"
        :disabled="readonly"
        :aria-label="tt('Group of rule {0}', [i + 1])"
        :placeholder="placeholder ?? tt('Group')"
        spellcheck="false"
        autocomplete="off"
        class="min-w-0 flex-1"
        @update:model-value="set(i, { group: $event ?? '' })"
      />
      <span class="text-[11.5px] text-muted">{{ tt('gets') }}</span>
      <div
        v-if="!readonly"
        class="min-w-0"
      >
        <UiSelect
          :model-value="m.role"
          :aria-label="tt('Role of rule {0}', [i + 1])"
          :options="ROLES"
          class="w-full"
          @update:model-value="set(i, { role: $event as UserRole })"
        />
      </div>
      <span
        v-else
        class="text-[12px] text-toned"
      >{{ roles.label(m.role) }}</span>
      <div
        v-if="!readonly"
        class="flex items-center gap-1"
      >
        <UiIconButton
          icon="up"
          :size="26"
          :icon-size="12"
          :label="tt('Move up')"
          :disabled="i === 0"
          @click="move(i, -1)"
        />
        <UiIconButton
          icon="down"
          :size="26"
          :icon-size="12"
          :label="tt('Move down')"
          :disabled="i === modelValue.length - 1"
          @click="move(i, 1)"
        />
        <UiIconButton
          icon="x"
          :size="26"
          :icon-size="12"
          :label="tt('Remove rule')"
          @click="remove(i)"
        />
      </div>
    </div>
    <p
      v-if="readonly && !modelValue.length"
      class="m-0 text-[12px] text-muted"
    >
      {{ tt('No rules: roles are managed in Users.') }}
    </p>
    <div v-if="!readonly && !hideAdd">
      <UiButton
        size="md"
        @click="add"
      >
        <UiIcon
          name="plus"
          :size="12"
        />{{ tt('Add rule') }}
      </UiButton>
    </div>
  </div>
</template>
