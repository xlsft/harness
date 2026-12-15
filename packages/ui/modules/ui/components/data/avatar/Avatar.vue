<script setup lang="ts">
import { avatarColor } from '../../../utils/avatarColor'

const props = withDefaults(defineProps<{ src?: string, name?: string, seed?: string, size?: number }>(), { src: '', name: '', seed: '', size: 22 })

const state = ref<{ failed?: boolean }>({})
const box = computed<{ width: string, height: string }>(() => ({ width: `${props.size}px`, height: `${props.size}px` }))

watch(() => props.src, () => {
  state.value.failed = undefined
})
</script>

<template>
  <img
    v-if="src && !state.failed"
    :src="src"
    alt=""
    :style="box"
    class="shrink-0 rounded-chip object-cover"
    @error="state.failed = true"
  >
  <span
    v-else
    aria-hidden="true"
    :style="{ ...box, background: avatarColor(seed || name), fontSize: `${Math.round(size * 0.46)}px` }"
    class="flex shrink-0 items-center justify-center rounded-chip font-bold text-white select-none"
  >{{ (name || seed || '?').trim().charAt(0).toUpperCase() || '?' }}</span>
</template>
