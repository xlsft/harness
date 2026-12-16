import type { UsageModel } from './types'

const USAGE_CHART_SLOTS = 5

/**
 * Keep a bounded chart palette for one usage panel.
 * @returns A resolver taking ranked models and returning distinct series plus any overflow.
 */
export function createUsageSeries() {
  const slots = Array.from<string | undefined>({ length: USAGE_CHART_SLOTS })
  return (models: Pick<UsageModel, 'key' | 'displayName'>[]) => {
    const top = models.slice(0, USAGE_CHART_SLOTS)
    const visible = new Set(top.map(model => model.key))
    const series = top.map(({ key, displayName }) => {
      let index = slots.indexOf(key)
      if (index < 0) index = slots.indexOf(undefined)
      if (index < 0) index = slots.findIndex(previous => previous !== undefined && !visible.has(previous))
      slots[index] = key
      return { key, name: displayName, colour: `var(--color-chart-${index + 1})` }
    })
    if (models.length > USAGE_CHART_SLOTS) series.push({ key: '__other', name: 'Other', colour: 'var(--color-dimmed)' })
    return series
  }
}
