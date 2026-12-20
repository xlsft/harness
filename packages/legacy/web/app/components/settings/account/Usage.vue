<script setup lang="ts">
import { useUsageReport } from '~/composables/settings/useUsageReport'
import { useUsageChart } from '~/composables/account/useUsageChart'
import { tokens, money, cost } from '~/lib/usage/format'
import type { UsageReport } from '~/lib/usage/types'

const {
  range, scope, directoryDays, isAdmin, snapshot, knownUsers, loading, error,
  exporting, exportCsv, exportError, exportNote
} = useUsageReport()
const errors = computed(() => [...new Set([error.value, exportError.value].filter(message => !!message))])
const report = computed<UsageReport | undefined>(() => snapshot.value?.report)
const RANGES = [
  { value: '1', label: tt('Last 24 hours') },
  { value: '7', label: tt('Last 7 days') },
  { value: '30', label: tt('Last 30 days') },
  { value: directoryDays, label: tt('Last 90 days') }
]
const scopes = computed(() => [
  { value: 'me', label: tt('Only me') },
  { value: 'all', label: tt('Everyone') },
  ...(knownUsers.value ?? []).map(u => ({ value: u.userId, label: u.name || u.username || u.email, hint: u.username ? `@${u.username}` : undefined, group: tt('Users') }))
])

const { metric, anyCost, series, resolveColour, bars, max, ticks, axisLabel, bucketLabel } = useUsageChart(report)

const summary = computed(() => {
  if (!report.value) return []
  const { totals, models } = report.value
  return [
    { label: tt('Tokens'), value: tokens(totals.totalTokens), detail: tt('{0} in · {1} out', [tokens(totals.inputTokens), tokens(totals.outputTokens)]) },
    { label: tt('Cached'), value: tokens(totals.cacheReadTokens), detail: tt('{0} written', [tokens(totals.cacheWriteTokens)]) },
    { label: tt('Requests'), value: totals.requests.toLocaleString(), detail: models.length === 1 ? tt('1 model') : tt('{0} models', [models.length]) },
    { label: tt('Spend'), value: anyCost.value ? money(totals.costUsd) : '—', detail: totals.unpricedTokens ? tt('Tokens without a price: {0}', [tokens(totals.unpricedTokens)]) : tt('All tokens priced') }
  ]
})

const hover = ref<number | null>(null)
const hovered = computed(() => hover.value === null ? null : bars.value[hover.value] ?? null)

const CLASS_LABEL: Record<string, string> = { main: tt('Conversation'), subagent: tt('Subagents'), compaction: tt('Compaction'), auxiliary: tt('Titles, classifier, summaries'), other: tt('Other') }
const classes = computed(() => {
  const all = report.value?.requestClasses ?? []
  const top = Math.max(1, ...all.map(c => c.totals.totalTokens))
  return all.map(c => ({ ...c, label: CLASS_LABEL[c.requestClass] ?? c.requestClass, share: c.totals.totalTokens / top }))
})
</script>

<template>
  <h2 class="set-h">
    {{ tt('Usage') }}
  </h2>
  <p class="set-sub">
    {{ tt('Track token usage and cost for {0} requests. Subscription and unpriced models show tokens only.', [scope === 'me' ? tt('your') : scope === 'all' ? tt('everyone\'s') : tt('this user\'s')]) }}
  </p>

  <div class="mb-4 flex flex-wrap items-center gap-2">
    <div class="w-[170px]">
      <UiSelect
        v-model="range"
        :options="RANGES"
        :aria-label="tt('Range')"
      />
    </div>
    <div
      v-if="isAdmin"
      class="w-[200px]"
    >
      <UiSelect
        v-model="scope"
        :options="scopes"
        :aria-label="tt('Whose usage')"
      />
    </div>
    <UiButton
      size="md"
      :disabled="exporting"
      @click="exportCsv"
    >
      <UiIcon
        name="download"
        :size="12"
      />{{ tt('Export CSV') }}
    </UiButton>
    <div
      v-if="anyCost"
      role="radiogroup"
      :aria-label="tt('Chart shows')"
      class="ml-auto flex border border-line text-[12px]"
    >
      <button
        v-for="m in (['tokens', 'cost'] as const)"
        :key="m"
        type="button"
        role="radio"
        :aria-checked="metric === m"
        class="h-7 px-2.5"
        :class="metric === m ? 'bg-raised text-strong' : 'text-muted hover:text-strong'"
        @click="metric = m"
      >
        {{ m === 'tokens' ? tt('Tokens') : tt('Cost') }}
      </button>
    </div>
    <UiLoader
      v-if="loading && report"
      variant="inline"
    />
  </div>
  <SettingsLoader v-if="loading && !report" />

  <UiNotice
    v-for="notice in errors"
    :key="notice"
    class="mb-3"
    variant="error"
    appearance="outline"
  >
    {{ notice }}
  </UiNotice>
  <UiNotice
    v-if="exportNote"
    class="mb-3"
    variant="warning"
    appearance="outline"
  >
    {{ exportNote }}
  </UiNotice>

  <template v-if="report">
    <div class="grid grid-cols-4 gap-2 max-md:grid-cols-2">
      <div
        v-for="tile in summary"
        :key="tile.label"
        class="set-tile flex flex-col gap-1 p-3"
      >
        <span class="text-[11.5px] text-muted">{{ tile.label }}</span>
        <span class="text-[20px] font-semibold text-strong">{{ tile.value }}</span>
        <span class="text-[11px] text-dimmed">{{ tile.detail }}</span>
      </div>
    </div>

    <!-- Stacked bars, one per bucket; hover shows the bucket's split. -->
    <div class="set-tile relative mt-3 p-4">
      <div class="mb-2 flex flex-wrap gap-x-3 gap-y-1 text-[11.5px] text-muted">
        <span
          v-for="s in series"
          :key="s.key"
          class="flex items-center gap-1.5"
        ><span
          class="size-2"
          :style="{ background: s.colour }"
        />{{ s.name }}</span>
      </div>
      <div class="relative flex h-[180px] pl-12">
        <div class="pointer-events-none absolute inset-0 left-12">
          <div
            v-for="f in [1, 0.5, 0]"
            :key="f"
            class="absolute inset-x-0 border-t border-line"
            :style="{ top: `${(1 - f) * 100}%` }"
          >
            <span class="absolute -top-2 -left-12 w-10 text-right text-[10.5px] text-dimmed">{{ axisLabel(max * f) }}</span>
          </div>
        </div>
        <div
          class="relative flex flex-1 items-end"
          @mouseleave="hover = null"
        >
          <div
            v-for="(bar, i) in bars"
            :key="bar.bucket.start"
            class="flex h-full min-w-0 flex-1 flex-col justify-end px-px"
            :class="hover === i ? 'bg-hover' : ''"
            @mouseenter="hover = i"
          >
            <div
              class="flex flex-col-reverse gap-[2px]"
              :style="{ height: `${(bar.total / max) * 100}%` }"
            >
              <div
                v-for="p in bar.parts"
                :key="p.key"
                class="min-h-px"
                :style="{ flexGrow: p.value, background: p.colour }"
              />
            </div>
          </div>
        </div>
      </div>
      <div class="relative mt-1 ml-12 h-4 text-[10.5px] text-dimmed">
        <span
          v-for="t in ticks"
          :key="t.i"
          class="absolute whitespace-nowrap"
          :style="t.i === 0 ? { left: 0 } : t.i === bars.length - 1 ? { right: 0 } : { left: `${((t.i + 0.5) / bars.length) * 100}%`, transform: 'translateX(-50%)' }"
        >{{ t.label }}</span>
      </div>
      <div
        v-if="hovered"
        class="pointer-events-none absolute top-3 right-3 z-10 min-w-[180px] border border-line-strong bg-hover px-2.5 py-2 text-[11.5px]"
      >
        <div class="mb-1 text-strong">
          {{ bucketLabel(hovered.bucket, true) }}
        </div>
        <div
          v-for="p in hovered.parts"
          :key="p.key"
          class="flex items-center gap-1.5 text-muted"
        >
          <span
            class="size-2"
            :style="{ background: p.colour }"
          /><span class="flex-1 truncate">{{ p.name }}</span><span class="text-strong">{{ axisLabel(p.value) }}</span>
        </div>
        <div class="mt-1 flex justify-between border-t border-line pt-1 text-muted">
          <span>{{ tt('{0} requests', [hovered.bucket.totals.requests]) }}</span><span class="text-strong">{{ metric === 'cost' ? cost(hovered.bucket.totals) : tokens(hovered.bucket.totals.totalTokens) }}</span>
        </div>
      </div>
      <p
        v-if="!report.totals.requests"
        class="absolute inset-0 m-0 flex items-center justify-center text-[12px] text-muted"
      >
        {{ tt('No requests in this range.') }}
      </p>
    </div>

    <template v-if="report.models.length">
      <SettingsAccountUsageTable
        :rows="report.models"
        :colour="resolveColour"
      />

      <h3 class="set-h mt-6 !text-[13px]">
        {{ tt('By kind of request') }}
      </h3>
      <p class="set-sub">
        {{ tt('See which tasks account for the most tokens.') }}
      </p>
      <div class="mt-2 flex flex-col gap-2">
        <div
          v-for="c in classes"
          :key="c.requestClass"
          class="grid grid-cols-[200px_1fr_70px] items-center gap-3 text-[12px] max-sm:grid-cols-[1fr_70px]"
        >
          <span class="truncate text-muted">{{ c.label }}</span>
          <span class="h-2 bg-raised max-sm:hidden"><span
            class="block h-full bg-accent"
            :style="{ width: `${c.share * 100}%` }"
          /></span>
          <span class="text-right text-strong">{{ tokens(c.totals.totalTokens) }}</span>
        </div>
      </div>
    </template>

    <SettingsAccountUsageTable
      v-if="snapshot?.users.length"
      :rows="snapshot.users"
      @select="scope = $event"
    />
  </template>
</template>
