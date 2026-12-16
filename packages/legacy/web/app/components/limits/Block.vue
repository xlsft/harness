<script setup lang="ts">
import { useProviderLimits } from '~/composables/settings/useProviderLimits'
// What the session's provider has left: its balance (credit read from the provider, or an estimate), this month's spend
// against a budget, and its plan's usage windows (5h, weekly) — or, for a session an ACP agent runs, the
// subscription limits the agent reports. The server leaves out what the user may not see; an ACP agent's limits
// never leave this computer. Renders nothing when there is nothing to show.
import type { LimitWindowView } from '~/lib/limits/types'
import { formatPercent, formatResetIn, usageTone, type UsageTone } from '~/lib/limits/format'
import type { SessionState } from '~/lib/session/types'

const props = defineProps<{ session: SessionState }>()
// The reset countdowns tick with the shared clock.
const now = useNow()

const acp = computed(() => props.session.meta.acp?.limits)
const view = useProviderLimits(() => props.session, () => !!acp.value)

const windows = computed<LimitWindowView[]>(() => acp.value
  ? acp.value.windows.map(w => ({ label: w.label, usedPercent: w.usedPercent, resetsAt: w.resetsAt }))
  : view.value?.windows ?? [])
const title = computed(() => acp.value ? `${props.session.meta.acp?.agentName || 'Agent'}${acp.value.planName ? ` · ${acp.value.planName}` : ''}` : view.value?.providerName ?? '')

function money(n: number, currency = 'USD') {
  return new Intl.NumberFormat(undefined, { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)
}
function resets(at: string) {
  const d = formatResetIn(at, now.value)
  return d ? `resets in ${d}` : ''
}
// Windows read as words, whatever short name the provider or the agent gives them.
const WINDOW_NAMES: Record<string, string> = {
  '1m': 'Per minute', '1h': 'Hourly', '5h': '5-hour limit', '1d': 'Daily', '24h': 'Daily', '7d': 'Weekly', '30d': 'Monthly',
  '7d Opus': 'Weekly · Opus', '7d Sonnet': 'Weekly · Sonnet'
}
const windowName = (label: string) => WINDOW_NAMES[label] ?? label
const TRACK = 'block h-1 overflow-hidden rounded-chip bg-raised'
const BAR = 'block h-full rounded-chip'
const TONE_BG: Record<UsageTone, string> = { ok: 'bg-accent', warn: 'bg-warn', bad: 'bg-bad' }
const tone = (pct: number) => TONE_BG[usageTone(pct)]
const balance = computed(() => view.value?.balance)
// A month with nothing priced and no budget set says nothing: the row stays out (XH-56).
const spend = computed(() => {
  const s = view.value?.spend
  return s && (s.spent > 0 || s.budget) ? s : undefined
})
const hasBalance = computed(() => !!balance.value && !balance.value.error && balance.value.balance !== undefined)
// An estimate shows its cents: it moves by small amounts, and they are how you see it is alive.
const balanceText = computed(() => {
  const b = balance.value!
  if (!b.estimated) return money(b.balance!, b.currency)
  return `~${new Intl.NumberFormat(undefined, { style: 'currency', currency: b.currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(b.balance!)}`
})
const balanceHint = computed<string | undefined>(() => {
  const b = balance.value
  if (b?.enabledKeys) return tt('Sum of reported key balances. Keys sharing an account may report the same funds.')
  if (b?.estimated) return tt('Estimated from recorded spending. Purchases outside Harness are excluded.')
  return undefined
})
const shown = computed(() => !!windows.value.length || (balance.value && !balance.value.error && balance.value.balance !== undefined) || !!spend.value)
</script>

<template>
  <div
    v-if="shown"
    class="-mx-[13px] mt-3 flex flex-col gap-3 border-t border-default px-[13px] pt-3 text-[12px]"
  >
    <span class="truncate text-muted">{{ title || tt('Limits') }}</span>
    <!-- Money on one line: what this month cost, and what is left. -->
    <div
      v-if="spend || hasBalance"
      class="flex flex-col gap-1.5"
    >
      <div class="flex items-baseline justify-between gap-4">
        <span
          v-if="spend"
          class="flex min-w-0 items-baseline gap-1.5"
        >
          <span class="truncate text-strong">{{ tt('This month') }}</span>
          <span
            class="shrink-0 text-muted tabular-nums"
            :title="spend.partial ? tt('Some requests had no price; this is a lower bound') : undefined"
          >{{ spend.partial ? '≥' : '' }}{{ money(spend.spent, spend.currency) }}<template v-if="spend.budget"> {{ tt('of {0}', [money(spend.budget, spend.currency)]) }}</template></span>
        </span>
        <span
          v-if="hasBalance"
          class="flex min-w-0 items-baseline gap-1.5"
        >
          <span class="truncate text-strong">{{ tt('Balance') }}</span>
          <span
            class="shrink-0 text-muted tabular-nums"
            :title="balanceHint"
          >{{ balanceText }}</span>
        </span>
      </div>
      <span
        v-if="spend?.budget"
        :class="TRACK"
      ><span
        :class="[BAR, tone((spend.spent / spend.budget) * 100)]"
        :style="{ width: `${Math.min(100, (spend.spent / spend.budget) * 100)}%` }"
      /></span>
      <span
        v-if="hasBalance && balance?.enabledKeys"
        class="text-xs text-muted"
      >
        {{ tt('Balances reported by {0} of {1} keys', [balance.reportingKeys ?? 0, balance.enabledKeys]) }}
      </span>
    </div>
    <div
      v-for="w in windows"
      :key="w.label"
      class="flex flex-col gap-1.5"
    >
      <div class="flex items-baseline gap-2">
        <span class="min-w-0 flex-1 truncate text-strong">{{ windowName(w.label) }}</span>
        <span class="shrink-0 text-[11.5px] text-muted">{{ resets(w.resetsAt) }}</span>
        <span class="shrink-0 text-muted tabular-nums">{{ w.remainingPercent !== undefined ? tt('{0} left · {1}/{2} keys', [formatPercent(w.remainingPercent), w.reportingKeys ?? 0, w.enabledKeys ?? 0]) : formatPercent(w.usedPercent) }}</span>
      </div>
      <span :class="TRACK"><span
        :class="[BAR, tone(w.usedPercent)]"
        :style="{ width: `${Math.min(100, w.remainingPercent === undefined ? w.usedPercent : 100 - w.usedPercent)}%` }"
      /></span>
    </div>
  </div>
</template>
