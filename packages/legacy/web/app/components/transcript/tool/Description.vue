<script setup lang="ts">
defineProps<{ text: string, running: boolean, verb?: string, failed?: boolean }>()
</script>

<template>
  <span class="grid min-w-0 truncate">
    <Transition
      name="h-description"
      type="transition"
      :appear="running"
      @before-leave="element => element.setAttribute('aria-hidden', 'true')"
    >
      <span
        :key="text"
        class="h-description col-start-1 row-start-1 block min-w-0 truncate"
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
