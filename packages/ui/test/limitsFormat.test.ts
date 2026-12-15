// @vitest-environment happy-dom
// XH-34: one percent precision and HH:MM reset countdowns across the limits UI.
// XH-56: a month with nothing priced and no budget set shows no "This month" row.
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/modules/rpc/runtime/mock'
import { markRaw, computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProviderLimitsResult } from '~/lib/limits/types'
import LimitsBlock from '~/components/limits/Block.vue'
import { formatPercent, formatResetIn, usageTone } from '~/lib/limits/format'
import { createSessionState } from '~/lib/session/reducer'
import { tt } from '~~/modules/locales/runtime'

describe('formatPercent', () => {
  it('keeps one decimal without noise', () => {
    expect(formatPercent(74)).toBe('74%')
    expect(formatPercent(74.25)).toBe('74.3%')
    expect(formatPercent(74.24)).toBe('74.2%')
    expect(formatPercent(0)).toBe('0%')
    expect(formatPercent(100)).toBe('100%')
    expect(formatPercent(-3)).toBe('0%')
    expect(formatPercent(102.34)).toBe('102.3%')
  })
})

describe('usageTone', () => {
  it('warns at 70% and goes bad at 90%', () => {
    expect([0, 69.9, 70, 89.9, 90, 100].map(usageTone)).toEqual(['ok', 'ok', 'warn', 'warn', 'bad', 'bad'])
  })
})

describe('formatResetIn', () => {
  const now = Date.parse('2026-12-06T12:00:00Z')
  const inMs = (ms: number) => new Date(now + ms).toISOString()

  it('reads HH:MM under a day', () => {
    expect(formatResetIn(inMs(5 * 3_600_000 + 7 * 60_000), now)).toBe('05:07')
    expect(formatResetIn(inMs(60 * 60_000), now)).toBe('01:00')
    expect(formatResetIn(inMs(42 * 60_000), now)).toBe('00:42')
    // About to reset: never 00:00 while time remains.
    expect(formatResetIn(inMs(30_000), now)).toBe('00:01')
  })

  it('switches to days at 24h', () => {
    expect(formatResetIn(inMs(23 * 3_600_000 + 59 * 60_000), now)).toBe('23:59')
    expect(formatResetIn(inMs(24 * 3_600_000), now)).toBe('1d')
    expect(formatResetIn(inMs(27 * 24 * 3_600_000), now)).toBe('27d')
  })

  it('says nothing for a past or unknown time', () => {
    expect(formatResetIn(inMs(-1000), now)).toBe('')
    expect(formatResetIn('', now)).toBe('')
    expect(formatResetIn('not a date', now)).toBe('')
  })
})

const NOW = Date.parse('2026-12-06T12:00:00Z')
let view: unknown
let wrapper: VueWrapper | undefined

beforeEach(() => {
  setActivePinia(createPinia())
  for (const [name, fn] of Object.entries({ ref, computed, watch, onMounted, onBeforeUnmount })) vi.stubGlobal(name, fn)
  vi.stubGlobal('tt', tt)
  vi.stubGlobal('useNow', () => ref(NOW))
  const transport = markRaw(new MockTransport())
  vi.spyOn(transport.limits(), 'getProviderLimits').mockImplementation(async () => ({ model: view, providers: [] }) as ProviderLimitsResult)
  useSessionStore().transport = transport
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  vi.unstubAllGlobals()
})

function mountBlock() {
  const s = createSessionState('s1')
  s.meta.model = 'm'
  wrapper = mount(LimitsBlock, {
    props: { session: s },
    global: { mocks: { tt } }
  })
  return wrapper
}

function limitsView(spend: unknown) {
  return {
    providerName: 'OpenRouter',
    windows: [{ label: '5h', usedPercent: 74.25, resetsAt: new Date(NOW + 5 * 3_600_000 + 7 * 60_000).toISOString() }],
    spend
  }
}

describe('LimitsBlock', () => {
  it('discards a previous session response even when the new session has no model', async () => {
    const pending = Promise.withResolvers<ProviderLimitsResult>()
    vi.mocked(useSessionStore().transport!.limits().getProviderLimits).mockReturnValueOnce(pending.promise)
    const w = mountBlock()
    await w.setProps({ session: createSessionState('s2') })
    pending.resolve(await new MockTransport().limits().getProviderLimits({ modelId: 'claude-opus-5-5' }))
    await flushPromises()
    expect(w.text()).toBe('')
  })

  it('shows fractional percents and HH:MM resets', async () => {
    view = limitsView(undefined)
    const w = mountBlock()
    await flushPromises()
    expect(w.text()).toContain('74.3%')
    expect(w.text()).toContain('resets in 05:07')
  })

  it('hides a month with nothing priced and no budget', async () => {
    view = limitsView({ currency: 'USD', spent: 0, period_start: '', partial: true })
    const w = mountBlock()
    await flushPromises()
    expect(w.text()).not.toContain('This month')
  })

  it('keeps the month row with a budget or real spend', async () => {
    view = limitsView({ currency: 'USD', spent: 0, period_start: '', partial: false, budget: 20 })
    let w = mountBlock()
    await flushPromises()
    expect(w.text()).toContain('This month')
    w.unmount()

    view = limitsView({ currency: 'USD', spent: 1.5, period_start: '', partial: false })
    w = mountBlock()
    await flushPromises()
    expect(w.text()).toContain('This month')
  })
})
