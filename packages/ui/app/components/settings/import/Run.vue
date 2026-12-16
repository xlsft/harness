<script setup lang="ts">
import { importCounts, importErrors, type ImportRun, type ImportStatus } from '~/lib/import/types'

const props = defineProps<{
  run: ImportRun
  statuses?: Record<ImportStatus, string>
  scanning?: string
  error?: string
  empty?: string
}>()
defineEmits<{ cancel: [], again: [] }>()

const percent = computed<number>(() => props.run.total ? Math.round((props.run.done / props.run.total) * 100) : 0)
const errors = computed(() => importErrors(props.run))
const items = computed(() => props.statuses ? props.run.items : errors.value)
const summary = computed<string>(() => {
  const c = importCounts(props.run)
  if (!props.statuses) return [
    [c.imported, 'imported'],
    [c.exists, 'already there'],
    [c.queued, 'waiting to upload'],
    [c.skipped, 'skipped'],
    [c.manual, 'to set up by hand'],
    [c.errors, c.errors === 1 ? 'error' : 'errors']
  ].filter(([n]) => n).map(([n, label]) => `${n} ${label}`).join(', ') || 'Nothing was imported.'
  const parts: string[] = []
  if (c.imported) parts.push(tt('{0} imported', [c.imported]))
  if (c.exists) parts.push(tt('{0} already there', [c.exists]))
  if (c.skipped) parts.push(tt('{0} skipped', [c.skipped]))
  if (c.manual) parts.push(tt('{0} to set up by hand', [c.manual]))
  if (c.errors) parts.push(tt('{0} failed', [c.errors]))
  return parts.join(', ') || tt('Nothing was imported.')
})
</script>

<template>
  <p
    v-if="scanning"
    class="set-sub"
  >
    {{ scanning }}
  </p>
  <p
    v-else-if="error"
    role="alert"
    class="set-sub text-error"
  >
    {{ error }}
  </p>
  <p
    v-else-if="empty"
    class="set-sub"
  >
    {{ empty }}
  </p>
  <slot v-else-if="run.phase === 'idle'" />
  <template v-else-if="run.phase === 'running'">
    <p class="set-sub">
      {{ tt('{0} of {1} · {2}', [run.done, run.total || '…', run.current || tt('Starting…')]) }}
    </p>
    <div
      role="progressbar"
      :aria-valuenow="percent"
      aria-valuemin="0"
      aria-valuemax="100"
      class="mb-3 h-1 w-full bg-line"
    >
      <div
        class="h-full bg-accent"
        :style="{ width: `${percent}%` }"
      />
    </div>
    <UiButton
      size="sm"
      @click="$emit('cancel')"
    >
      {{ tt('Cancel') }}
    </UiButton>
  </template>
  <template v-else>
    <p class="set-sub">
      <template v-if="run.phase === 'cancelled'">
        {{ tt('Cancelled after {0} of {1}. Importing again goes on from here.', [run.done, run.total]) }}
      </template>
      <template v-else-if="run.phase === 'failed'">
        {{ tt('Stopped: {0}', [run.error]) }}
      </template>
      <template v-else>
        {{ tt('Done.') }}
      </template>
      {{ summary }}
    </p>
    <ul
      v-if="statuses || errors.length"
      :aria-label="statuses ? tt('Import report') : tt('Import errors')"
      class="m-0 mb-3 flex list-none flex-col gap-1 p-0 text-[12px]"
    >
      <li
        v-for="(item, index) in items"
        :key="index"
      >
        <span class="text-strong">{{ item.kind }} {{ item.name }}</span>
        <span
          class="ml-2"
          :class="statuses && item.status === 'error' ? 'text-error' : 'text-muted'"
        >{{ statuses?.[item.status] }}<template v-if="statuses && item.note"> · </template>{{ item.note }}</span>
      </li>
    </ul>
    <p
      v-if="statuses && errors.length"
      class="m-0 mb-3 text-[12px] text-error"
    >
      {{ tt('{0} could not be imported.', [errors.length]) }}
    </p>
    <UiButton
      size="sm"
      @click="$emit('again')"
    >
      {{ tt('Back to the list') }}
    </UiButton>
  </template>
</template>
