<script setup lang="ts">
const props = defineProps<{ roles: string[], label: string, disabled?: boolean }>()
const selected = defineModel<string[]>({ required: true })

function toggle(role: string, checked: boolean) {
  selected.value = checked
    ? selected.value.filter(value => value !== role)
    : [...selected.value, role]
}

const choices = computed(() => {
  const assigned = new Set(selected.value)
  return props.roles.map(role => ({ role, checked: assigned.has(role) }))
})
</script>

<template>
  <div
    class="flex flex-wrap items-center gap-1.5"
    role="group"
    :aria-label="label"
  >
    <span class="set-desc mb-1 w-full">{{ label }}</span>
    <UiButton
      v-for="{ role, checked } in choices"
      :key="role"
      size="md"
      :variant="checked ? 'primary' : 'outline'"
      :aria-pressed="checked"
      :disabled="disabled"
      @click="toggle(role, checked)"
    >
      {{ role.charAt(0).toUpperCase() + role.slice(1) }}
    </UiButton>
  </div>
</template>
