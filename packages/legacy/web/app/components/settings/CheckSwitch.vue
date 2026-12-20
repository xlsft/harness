<script setup lang="ts">
defineProps<{ checked: boolean, label: string, description?: string, disabled?: boolean }>()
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
      class="flex size-3.5 shrink-0 items-center justify-center border"
      :class="checked ? 'border-accent bg-accent' : 'border-accented'"
    ><UiIcon
      v-if="checked"
      name="check"
      :size="10"
      class="text-strong"
    /></span>
    <slot>
      <span
        v-if="description"
        class="flex min-w-0 flex-col text-left"
      >
        <span class="truncate text-strong">{{ label }}</span>
        <span class="truncate text-[11px] text-muted">{{ description }}</span>
      </span>
      <template v-else>
        {{ label }}
      </template>
    </slot>
  </button>
</template>
