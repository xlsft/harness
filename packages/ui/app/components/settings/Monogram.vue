<script setup lang="ts">
// Square icon of a provider preset: its logo when one is bundled (utils/providerLogos.ts, keyed by the
// preset's icon), an app icon (`icon`, e.g. custom providers), else the text ("TS"). Nothing is fetched.
import { PROVIDER_LOGOS } from '~/utils/providerLogos'
import type { IconName } from '~~/modules/ui/utils/icons'

const props = defineProps<{ text?: string, icon?: IconName, dim?: boolean }>()
const logo = computed<string | undefined>(() => props.text && Object.hasOwn(PROVIDER_LOGOS, props.text) ? PROVIDER_LOGOS[props.text] : undefined)
const src = computed<string>(() => `data:image/svg+xml,${encodeURIComponent(logo.value ?? '').replaceAll('\'', '%27')}`)
</script>

<template>
  <span
    aria-hidden="true"
    class="flex size-7 shrink-0 items-center justify-center rounded-control border border-line bg-raised font-mono text-[10.5px] font-semibold tracking-wide"
    :class="[dim ? 'text-dimmed' : 'text-strong', logo && dim ? 'opacity-60' : '']"
  >
    <span
      v-if="logo?.includes('currentColor')"
      class="size-4 bg-current"
      :style="{ mask: `url('${src}') center / contain no-repeat` }"
    />
    <img
      v-else-if="logo"
      class="size-4"
      :src="src"
      alt=""
    >
    <UiIcon
      v-else-if="icon"
      :name="icon"
      :size="15"
    />
    <template v-else>{{ (text ?? '').slice(0, 2) }}</template>
  </span>
</template>
