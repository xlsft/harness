<script setup lang="ts">
defineProps<{ quote: string, comment: string, index: number, multiple: boolean }>()
</script>

<template>
  <span class="flex min-w-0 items-start gap-1.5 text-left text-xs">
    <UiIcon
      name="comment"
      :size="15"
      class="mt-0.5 shrink-0 text-muted"
    />
    <span class="min-w-0 leading-relaxed">
      <span class="block truncate text-strong">
        <span
          v-if="multiple && comment"
          class="text-accent"
        >{{ index + 1 }} · </span>
        {{ comment || tt('Annotation {0}', [index + 1]) }}
      </span>
      <span class="block truncate text-muted">“{{ quote }}”</span>
    </span>
  </span>
</template>
