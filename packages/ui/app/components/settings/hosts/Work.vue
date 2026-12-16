<script setup lang="ts">
import { workStateText, type HostWorkView } from '~/lib/hosts/types'

defineProps<{ work: HostWorkView[] }>()
const emit = defineEmits<{ cancel: [id: string] }>()

const WORK_VISIBLE_LIMIT = 20
const WORK_ACTIVE_STATES: HostWorkView['state'][] = ['queued', 'preparing', 'running']
</script>

<template>
  <section
    v-if="work.length"
    :aria-label="tt('Your work on always-on machines')"
    class="mb-8 flex flex-col"
  >
    <h3 class="m-0 mb-3 text-[13px] font-semibold text-strong">
      {{ tt('Your work on always-on machines') }}
    </h3>
    <div class="overflow-hidden border border-default text-[12.5px]">
      <div
        v-for="(w, i) in work.slice(0, WORK_VISIBLE_LIMIT)"
        :key="w.id"
        class="flex flex-wrap items-center gap-2 px-3 py-2"
        :class="{ 'border-t border-default': i > 0 }"
      >
        <span class="min-w-0 flex-1 truncate text-toned">{{ w.title || w.repositoryKey }}</span>
        <span class="text-muted">{{ w.hostName }}</span>
        <span class="text-muted">{{ workStateText(w) }}</span>
        <a
          v-if="w.pullRequestUrl"
          :href="w.pullRequestUrl"
          target="_blank"
          rel="noopener"
          class="text-accent"
        >{{ tt('Pull request') }}</a>
        <UiButton
          v-if="WORK_ACTIVE_STATES.includes(w.state)"
          size="sm"
          @click="emit('cancel', w.id)"
        >
          {{ tt('Cancel') }}
        </UiButton>
      </div>
    </div>
  </section>
</template>
