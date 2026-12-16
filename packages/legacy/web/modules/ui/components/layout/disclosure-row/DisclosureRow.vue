<script setup lang="ts">
defineProps<{ expanded: boolean, wrap?: boolean, standalone?: boolean }>()
const emit = defineEmits<{ toggle: [] }>()
</script>

<template>
  <div
    class="flex flex-col"
    :class="standalone ? 'overflow-hidden rounded-box' : 'border-b border-default last:border-b-0'"
  >
    <button
      type="button"
      class="flex items-center rounded-none px-3 text-left text-[12.5px] hover:bg-hover focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-accent"
      :class="wrap ? 'flex-wrap gap-x-3 gap-y-1 py-2.5' : 'gap-2 py-2'"
      :aria-expanded="expanded"
      @click="emit('toggle')"
    >
      <slot name="summary" />
      <UiIcon
        :name="expanded ? 'up' : 'down'"
        :size="12"
        class="text-muted"
      />
    </button>
    <div
      v-if="expanded"
      class="flex flex-col gap-3 border-t border-default p-3 text-xs"
    >
      <slot />
    </div>
  </div>
</template>
