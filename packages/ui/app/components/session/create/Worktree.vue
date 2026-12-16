<script setup lang="ts">
const props = defineProps<{ detail?: string }>()
const worktree = defineModel<boolean>({ required: true })

const border = computed<string>(() => {
  if (!props.detail) return 'border-transparent'
  return worktree.value ? 'border-accent bg-raised' : 'border-accented bg-surface hover:bg-raised'
})
</script>

<template>
  <button
    type="button"
    role="switch"
    :aria-checked="worktree"
    :class="border"
    @click="worktree = !worktree"
  >
    <UiIcon
      :name="worktree ? 'checkbox-checked' : 'checkbox'"
      :size="detail ? 14 : 12"
      :class="worktree ? 'text-accent' : detail && 'text-muted'"
    />
    <span :class="(worktree || detail) && 'text-strong'">{{ worktree || !detail ? tt('Worktree') : tt('Work in a worktree') }}</span>
    <span
      v-if="detail"
      class="min-w-0 truncate text-muted"
    >{{ detail }}</span>
  </button>
</template>
