<script setup lang="ts">
import type { ExtensionFact } from '~/composables/extensions/useExtensionFacts'

defineOptions({ inheritAttrs: false })
defineProps<{ groups: ExtensionFact[][] }>()
</script>

<template>
  <dl
    v-for="(rows, index) in groups"
    :key="index"
    v-bind="$attrs"
    class="m-0 grid grid-cols-1 gap-x-3 gap-y-1.5 text-xs sm:grid-cols-4"
  >
    <template
      v-for="row in rows"
      :key="row.label"
    >
      <dt class="text-muted">
        {{ row.label }}
      </dt>
      <dd class="m-0 flex min-w-0 flex-col gap-1 wrap-anywhere text-toned sm:col-span-3">
        <slot
          v-if="'slot' in row"
          :name="row.slot"
        />
        <AppExternalLink
          v-else-if="row.format === 'link'"
          :href="row.value"
        >
          {{ row.value }}
        </AppExternalLink>
        <code v-else-if="row.format === 'code'">{{ row.value }}</code>
        <span
          v-else-if="row.format === 'muted'"
          class="text-muted"
        >{{ row.value }}</span>
        <span
          v-else-if="row.format === 'warning'"
          class="text-warn"
        >{{ row.value }}</span>
        <template v-else>
          {{ row.value }}
        </template>
      </dd>
    </template>
  </dl>
</template>
