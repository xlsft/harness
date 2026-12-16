<script setup lang="ts">
import { DEFAULT_LOGO_HEIGHT } from '~/lib/serverLogo'
import { useAppearance } from '~/composables/settings/useAppearance'
import type { ServerBranding } from '~/gen/harness/auth/v1/directory_pb'
import type { ThemeKind } from '~/themes'

const props = defineProps<{ preview?: ServerBranding, mode?: ThemeKind, sidebar?: boolean }>()
const store = useBrandingStore()
const { kind } = useAppearance()
const brand = computed(() => props.preview ?? store.identity)
const height = computed(() => (brand.value?.logoHeight || DEFAULT_LOGO_HEIGHT) + 'px')
const dark = computed(() => (props.mode ?? kind.value) === 'dark')
const short = computed(() => (dark.value ? brand.value?.darkShortLogo : brand.value?.lightShortLogo) || brand.value?.logoDataUrl)
const long = computed(() => dark.value ? brand.value?.darkLongLogo : brand.value?.lightLongLogo)
if (!props.preview) {
  onMounted(() => window.addEventListener('focus', store.refresh))
  onBeforeUnmount(() => window.removeEventListener('focus', store.refresh))
}
</script>

<template>
  <div
    v-if="brand && (brand.name || short || long)"
    class="min-w-0"
    :title="brand.name"
  >
    <img
      v-if="long"
      :src="long"
      :alt="brand.name"
      :style="{ height }"
      class="w-auto max-w-full object-contain object-left"
      :class="sidebar && 'hidden @[164px]:block'"
    >
    <div
      v-if="sidebar || !long"
      class="min-w-0 items-center gap-2 flex"
      :class="sidebar && long && '@[164px]:hidden'"
    >
      <img
        v-if="short"
        :src="short"
        :alt="brand.name"
        :style="{ height }"
        class="w-auto max-w-full shrink-0 object-contain"
      >
      <UiMark
        v-else
        :width="18"
        class="shrink-0"
      />
      <span
        v-if="brand.name"
        class="truncate text-sm font-semibold"
        :class="[sidebar && 'hidden @[164px]:inline', !preview && 'text-strong']"
      >{{ brand.name }}</span>
    </div>
  </div>
  <slot v-else />
</template>
