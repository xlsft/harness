<script setup lang="ts">
defineProps<{ roles: string[], label: string, disabled?: boolean }>()
const selected = defineModel<string[]>({ required: true })

function toggle(role: string) {
  selected.value = selected.value.includes(role)
    ? selected.value.filter(value => value !== role)
    : [...selected.value, role]
}
</script>

<template>
  <div
    class="flex flex-wrap items-center gap-1.5"
    role="group"
    :aria-label="label"
  >
    <span class="text-[11px] text-muted">{{ label }}</span>
    <UiButton
      v-for="role in roles"
      :key="role"
      :variant="selected.includes(role) ? 'primary' : 'outline'"
      :aria-pressed="selected.includes(role)"
      :disabled="disabled"
      @click="toggle(role)"
    >
      {{ role }}
    </UiButton>
  </div>
</template>
