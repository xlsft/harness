<script setup lang="ts">
defineProps<{ text: string, running: boolean, verb?: string, failed?: boolean }>()
</script>

<template>
  <span class="min-w-0 truncate">
    <Transition
      name="h-description"
      type="transition"
      mode="out-in"
      :appear="running"
    >
      <span
        :key="text"
        class="block truncate"
        :class="{ 'h-shimmer': running }"
      >
        <span
          v-if="verb"
          class="mr-1"
          :class="{ 'text-bad': failed }"
        >{{ verb }}</span><span :class="{ 'text-strong': verb && !running }">{{ text }}</span>
      </span>
    </Transition>
  </span>
</template>
