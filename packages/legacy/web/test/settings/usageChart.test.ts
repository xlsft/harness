import { effectScope, nextTick, shallowRef } from 'vue'
import { expect, it } from 'vitest'
import { useUsageChart } from '~/composables/account/useUsageChart'
import { MockUsageApi } from '~~/test/fixtures/settings/usage'
import { emptyUsageTotals, type UsageReport } from '~/lib/usage/types'

it('stacks overflow models in their table colour and falls back to tokens for unpriced reports', async () => {
  const source = await new MockUsageApi(true).getMyUsage()
  const totals = { ...emptyUsageTotals(), totalTokens: 10, inputTokens: 10, costUsd: 1, requests: 1 }
  const models = Array.from({ length: 7 }, (_, index) => ({ ...source.models[0]!, key: String(index), totals }))
  const bucket = {
    start: source.from, models: models.map(model => ({ modelKey: model.key, totals })),
    totals: { ...totals, requests: 7, totalTokens: 70, inputTokens: 70, costUsd: 7 }
  }
  const report = shallowRef<UsageReport>({ ...source, models, buckets: [bucket], totals: bucket.totals })
  const scope = effectScope()
  const chart = scope.run(() => useUsageChart(report))!
  try {
    const colour = chart.resolveColour('5')
    expect(colour).toBe('var(--color-dimmed)')
    expect(chart.resolveColour('6')).toBe(colour)
    expect(chart.bars.value[0]!.parts.at(-1)).toMatchObject({ colour, value: 20 })
    expect(chart.max.value).toBe(100)
    chart.metric.value = 'cost'
    expect(chart.bars.value[0]!.parts.at(-1)).toMatchObject({ colour, value: 2 })
    expect(chart.max.value).toBe(10)
    report.value = { ...source, models: [], buckets: [], totals: emptyUsageTotals() }
    await nextTick()
    expect(chart.metric.value).toBe('tokens')
    expect(chart.max.value).toBe(1)
  } finally {
    scope.stop()
  }
})
