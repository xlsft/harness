import { computed, ref, watch, type Ref } from 'vue'
import { money, tokens } from '~/lib/usage/format'
import { createUsageSeries } from '~/lib/usage/series'
import type { UsageBucketPoint, UsageReport, UsageTotals } from '~/lib/usage/types'

/**
 * Project a usage report onto one palette shared by the chart and model table.
 * @param report Latest accepted report for the selected filters.
 * @returns Available metric, stacked buckets, axis labels and model colours.
 */
export function useUsageChart(report: Readonly<Ref<UsageReport | undefined>>) {
  const resolveSeries = createUsageSeries()
  const metric = ref<'tokens' | 'cost'>('tokens')
  const anyCost = computed<boolean>(() => !!report.value && report.value.totals.unpricedTokens < report.value.totals.totalTokens)
  const series = computed<ReturnType<typeof resolveSeries>>(() => resolveSeries(report.value?.models ?? []))
  const palette = computed(() => new Map(series.value.map(item => [item.key, item])))

  function resolveModel(key: string) {
    return palette.value.get(key) ?? palette.value.get('__other')
  }

  function resolveColour(key: string) {
    return resolveModel(key)?.colour
  }

  function resolveValue(totals: UsageTotals) {
    return metric.value === 'cost' ? totals.costUsd : totals.totalTokens
  }

  function resolveBar(bucket: UsageBucketPoint) {
    const values = new Map<string, number>()
    for (const model of bucket.models) {
      const item = resolveModel(model.modelKey)
      if (item) values.set(item.key, (values.get(item.key) ?? 0) + resolveValue(model.totals))
    }
    const parts = series.value.map(item => ({ ...item, value: values.get(item.key) ?? 0 })).filter(part => part.value > 0)
    return { bucket, total: resolveValue(bucket.totals), parts }
  }

  function axisLabel(value: number) {
    return metric.value === 'cost' ? money(value) : tokens(value)
  }

  function bucketLabel(bucket: UsageBucketPoint, long = false) {
    const date = new Date(bucket.start)
    if (report.value?.bucket === 'hour') return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', ...(long ? { day: 'numeric', month: 'short' } : {}) })
    return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(long ? { weekday: 'short' } : {}) })
  }

  const bars = computed<ReturnType<typeof resolveBar>[]>(() => (report.value?.buckets ?? []).map(resolveBar))
  const max = computed<number>(() => {
    const peak = Math.max(0, ...bars.value.map(bar => bar.total))
    if (!peak) return 1
    const scale = 10 ** Math.floor(Math.log10(peak))
    return [1, 2, 5, 10].map(step => step * scale).find(value => value >= peak)!
  })
  const ticks = computed<{ i: number, label: string }[]>(() => {
    const last = bars.value.length - 1
    if (last < 1) return []
    return [0, Math.floor(last / 2), last].map(i => ({ i, label: bucketLabel(bars.value[i]!.bucket) }))
  })

  watch(anyCost, (available) => {
    if (!available) metric.value = 'tokens'
  })

  return { metric, anyCost, series, resolveColour, bars, max, ticks, axisLabel, bucketLabel }
}
