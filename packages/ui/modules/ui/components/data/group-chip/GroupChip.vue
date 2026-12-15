<script setup lang="ts">
import { avatarColor } from '../../../utils/avatarColor'

defineProps<{ name: string }>()
</script>

<template>
  <span
    class="inline-flex max-w-full items-center truncate rounded-chip px-1.5 text-[10.5px] leading-[16px] text-white"
    :style="{ background: avatarColor(`group:${name}`) }"
    :title="name"
  >{{ name }}</span>
</template>
