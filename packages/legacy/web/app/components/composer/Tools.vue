<script setup lang="ts">
import { useComposerTools } from '~/composables/composer/useComposerTools'

const emit = defineEmits<{ select: [] }>()
const { items, canRecord, showAwake, awake, isOpen, methods } = useComposerTools(() => emit('select'))
</script>

<template>
  <UiMenuItem
    v-for="item in items"
    :key="item.pane"
    role="menuitemcheckbox"
    :checked="isOpen(item.pane)"
    :icon="item.icon"
    :kbd="item.kbd"
    gap="gap-2.5"
    @click="methods.choose(item.pane)"
  >
    {{ item.label }}
  </UiMenuItem>
  <template v-if="canRecord">
    <div class="h-px bg-line" />
    <UiMenuItem
      icon="monitor"
      :description="tt('Show a workflow once; the agent turns it into a skill')"
      gap="gap-2.5"
      @click="methods.recordDemo"
    >
      {{ tt('Record a demo') }}
    </UiMenuItem>
  </template>
  <template v-if="showAwake">
    <div class="h-px bg-line-strong" />
    <UiMenuItem
      role="menuitemcheckbox"
      :checked="awake"
      icon="sun"
      :description="tt('While this session works')"
      gap="gap-2.5"
      reserve
      @click="methods.toggleAwake"
    >
      {{ tt('Keep computer awake') }}
    </UiMenuItem>
  </template>
</template>
