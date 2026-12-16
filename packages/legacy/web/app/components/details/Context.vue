<script setup lang="ts">
// The Context section of the session details: one row (percentage and a bar) that expands into the breakdown
// (ContextBreakdown).
import type { SessionState } from '~/lib/session/types'
import { resolveSessionContext, type ContextUsageVM } from '~/lib/session/context'

const props = defineProps<{ session: SessionState }>()
const store = useSessionStore()

const open = ref<boolean>(false)
const usage = ref<ContextUsageVM | null>(null)

const context = computed(() => resolveSessionContext(props.session, store.models, usage.value))
const pct = computed<number>(() => Math.min(100, context.value.percent))
watch(() => props.session.meta.id, () => (usage.value = null))
</script>

<template>
  <DetailsSection :title="tt('Context')">
    <template #header>
      <button
        type="button"
        class="-mx-[9px] -my-1 flex items-center gap-2 rounded-none px-[9px] py-1 text-left hover:bg-hover"
        :aria-expanded="context.breakdown ? open : undefined"
        :disabled="!context.breakdown"
        @click="open = !open"
      >
        <span class="text-[12px] text-muted">{{ tt('Context') }}</span>
        <UiIcon
          v-if="context.breakdown"
          name="right"
          :size="12"
          class="shrink-0 text-muted transition-transform"
          :class="open && 'rotate-90'"
        />
        <span class="flex-1" />
        <span class="shrink-0 text-[12px] text-strong tabular-nums">{{ pct }}%</span>
        <span class="flex h-1 w-12 shrink-0 bg-raised">
          <span
            class="bg-accent"
            :style="{ width: `${pct}%` }"
          />
        </span>
      </button>
    </template>

    <div
      v-if="open && context.breakdown"
      class="flex flex-col pt-2.5"
    >
      <ContextBreakdown
        v-model:usage="usage"
        :session="session"
      />
    </div>
  </DetailsSection>
</template>
