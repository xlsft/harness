<script setup lang="ts">
// Small check-box switch with its text, as on the provider cards ("default for everyone", "use for me").
defineProps<{ checked: boolean, label: string, disabled?: boolean }>()
defineEmits<{ toggle: [] }>()
</script>

<template>
  <button
    type="button"
    role="switch"
    :aria-checked="checked"
    :aria-label="label"
    :disabled="disabled"
    class="flex items-center gap-1.5 disabled:cursor-default"
    :class="checked ? 'text-strong' : 'text-muted hover:text-strong disabled:hover:text-muted'"
    @click="$emit('toggle')"
  >
    <span
      class="flex size-3.5 items-center justify-center border"
      :class="checked ? 'border-accent bg-accent' : 'border-accented'"
    ><UiIcon
      v-if="checked"
      name="check"
      :size="10"
      class="text-strong"
    /></span>
    <slot />
  </button>
</template>
