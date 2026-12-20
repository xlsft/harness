<script setup lang="ts">
import { CHAT_REACTIONS } from '../../../../../shared/reactions'
import { useReaction } from '~/composables/account/useReaction'

const props = defineProps<{ variant: 'settings' | 'message', selected?: string }>()
const emit = defineEmits<{ react: [emoji: string] }>()
const { current, select } = useReaction()
const state = ref<{ open?: boolean, burst?: boolean }>({})
const REACTION_MESSAGE = 'size-[26px] rounded-control leading-none'
const PARTICLE_COUNT = 8

watch(() => props.selected, (emoji, previous) => {
  state.value.burst = !!emoji && !previous && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
})
</script>

<template>
  <span
    v-if="selected"
    role="img"
    :aria-label="selected"
    class="relative flex shrink-0 items-center justify-center bg-raised"
    :class="REACTION_MESSAGE"
  >
    <span class="text-[11px]">{{ selected === '❤' ? '❤️' : selected }}</span>
    <span
      v-if="state.burst"
      aria-hidden="true"
      class="pointer-events-none absolute inset-0 z-10 text-[11px]"
      @animationend="state.burst = undefined"
    >
      <span
        v-for="index in PARTICLE_COUNT"
        :key="index"
        data-reaction-particle
        class="absolute inset-0 grid place-items-center"
        :style="{ '--angle': (index * 360 / PARTICLE_COUNT) + 'deg' }"
      >{{ selected === '❤' ? '❤️' : selected }}</span>
    </span>
  </span>
  <UPopover
    v-else
    v-model:open="state.open"
    :content="{ side: 'top', align: variant === 'settings' ? 'end' : 'start', sideOffset: 4 }"
  >
    <button
      type="button"
      :aria-label="variant === 'settings' ? tt('Default reaction') : tt('React')"
      :title="variant === 'settings' ? tt('Default reaction') : tt('React')"
      class="group/reaction flex shrink-0 items-center justify-center gap-2 border hover:bg-hover focus-visible:outline focus-visible:outline-accent active:bg-raised"
      :class="[variant === 'settings' ? 'h-8 border-accented bg-default px-2' : [REACTION_MESSAGE, 'border-transparent'], state.open && 'bg-raised']"
    >
      <span :class="[variant === 'message' && 'text-[11px]', variant === 'message' && !state.open && 'opacity-75 grayscale group-hover/reaction:opacity-100 group-hover/reaction:grayscale-0']">{{ current === '❤' ? '❤️' : current }}</span>
      <UiIcon
        v-if="variant === 'settings'"
        name="down"
        :size="12"
        class="text-muted"
      />
    </button>
    <template #content>
      <div
        role="group"
        :aria-label="variant === 'settings' ? tt('Default reaction') : tt('React')"
        class="menu-panel grid grid-cols-5 gap-1"
      >
        <button
          v-for="(name, emoji) in CHAT_REACTIONS"
          :key="emoji"
          type="button"
          :title="name"
          :aria-pressed="variant === 'settings' ? current === emoji : undefined"
          class="flex size-8 items-center justify-center rounded-control border text-[16px] leading-none hover:bg-raised focus-visible:bg-raised focus-visible:outline focus-visible:outline-accent active:bg-accent/25"
          :class="current === emoji ? 'border-accent' : 'border-transparent'"
          @click="state.open = undefined; variant === 'settings' ? select(emoji) : emit('react', emoji)"
        >
          {{ emoji === '❤' ? '❤️' : emoji }}
        </button>
      </div>
    </template>
  </UPopover>
</template>

<style scoped>
[data-reaction-particle] {
  animation: reaction-burst 520ms ease-out both;
}

@keyframes reaction-burst {
  from { transform: rotate(var(--angle)) translateY(0) rotate(calc(-1 * var(--angle))) scale(.8); }
  55% { opacity: 1; }
  to {
    opacity: 0;
    transform: rotate(var(--angle)) translateY(-3rem) rotate(calc(-1 * var(--angle))) scale(.35);
  }
}
</style>
