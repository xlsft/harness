import { expect, it } from 'vitest'
import { createUsageSeries } from '~/lib/usage/series'

function models(keys: string) {
  return [...keys].map(key => ({ key, displayName: key }))
}

it('keeps returning models distinct when disjoint ranges merge', () => {
  const series = createUsageSeries()
  series(models('abcde'))
  const current = series(models('fghij'))
  const merged = series(models('afhjbc'))
  expect(new Set(merged.map(item => item.colour)).size).toBe(6)
  expect(merged[1]).toEqual(current[0])
  expect(merged.at(-1)?.key).toBe('__other')
  expect(series(models('bjhfa'))).toEqual(merged.slice(0, 5).reverse())
})

it('reuses a colour after an empty range and keeps panels independent', () => {
  const series = createUsageSeries()
  const first = series(models('a'))
  expect(series([])).toEqual([])
  expect(series(models('ba'))[1]).toEqual(first[0])
  expect(createUsageSeries()(models('b'))[0]?.colour).toEqual(first[0]?.colour)
})
