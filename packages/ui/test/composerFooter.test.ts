// @vitest-environment happy-dom
// XH-57: the footer ring takes the colour of the most used limit, so a yellow or red limit is visible without
// opening the popup.
import { createPinia, setActivePinia } from 'pinia'
import { create } from '@bufbuild/protobuf'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, onMounted, ref, watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ContextBreakdown from '~/components/context/Breakdown.vue'
import { ContextUsageSchema } from '~/gen/harness/agent/v1/agent_pb'
import { contextUsageFromProto, resolveSessionContext } from '~/lib/session/context'
import ComposerFooter from '~/components/composer/Footer.vue'
import { AcpAgentLimitsSchema, AcpLimitWindowSchema, AcpModelSchema, AcpSessionStateSchema } from '~/gen/harness/agent/v1/acp_pb'
import { createSessionState } from '~/lib/session/reducer'
import { tt } from '~~/modules/locales/runtime'

let wrapper: VueWrapper | undefined

beforeEach(() => {
  setActivePinia(createPinia())
  for (const [name, fn] of Object.entries({ ref, computed, watch, onMounted })) vi.stubGlobal(name, fn)
  vi.stubGlobal('tt', tt)
  vi.stubGlobal('modelEfforts', () => [])
  vi.stubGlobal('useSessionStore', () => ({ transport: undefined, models: [], effort: {} }))
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  vi.unstubAllGlobals()
})

function sessionWith(windows: number[], used = 0, window = 0) {
  const acp = create(AcpSessionStateSchema, {
    agentName: 'Claude',
    models: [create(AcpModelSchema, { id: 'm', name: 'Opus' })],
    currentModelId: 'm',
    contextUsedTokens: BigInt(used),
    contextWindowTokens: BigInt(window),
    limits: windows.length
      ? create(AcpAgentLimitsSchema, {
          windows: windows.map((usedPercent, i) => create(AcpLimitWindowSchema, { label: `w${i}`, usedPercent }))
        })
      : undefined
  })
  return createSessionState('s1', { engine: 'acp:claude', acp })
}

function mountFooter(session: ReturnType<typeof createSessionState>) {
  wrapper = mount(ComposerFooter, {
    props: { session },
    global: {
      stubs: {
        UiKeys: true,
        ComposerPluginStatusItems: true,
        ComposerSessionControls: true,
        ContextBreakdown: true,
        LimitsBlock: true,
        UPopover: { props: ['open'], emits: ['update:open'], template: '<div><slot /><slot name="content" /></div>' }
      },
      mocks: { tt }
    }
  })
  return wrapper.findAll('circle')[1]!
}

describe('the footer usage ring', () => {
  it('is accent while every limit is below 70%', () => {
    expect(mountFooter(sessionWith([33, 69.9])).attributes('stroke')).toBe('var(--color-accent)')
  })

  it('turns yellow when any limit is yellow', () => {
    expect(mountFooter(sessionWith([89, 33])).attributes('stroke')).toBe('var(--color-warn)')
  })

  it('turns red when any limit is red, whatever else is yellow', () => {
    expect(mountFooter(sessionWith([89, 91])).attributes('stroke')).toBe('var(--color-bad)')
  })

  it('leaves the ring accent for context, which has no limit tone', () => {
    expect(mountFooter(sessionWith([], 95, 100)).attributes('stroke')).toBe('var(--color-accent)')
  })
})

it('keeps missing agent capacity unknown in the ring and estimates warnings independently of matching server models', () => {
  const session = sessionWith([], 210_000)
  session.meta.model = 'm'
  const summary = resolveSessionContext(session, [{ id: 'm', contextWindow: 500_000, provider: '', price: '' }])
  expect(summary).toMatchObject({ used: 210_000, percent: 105, nearLimit: true, ringWindow: 0, ringPercent: 0 })
  expect(mountFooter(session).attributes('stroke-dasharray')).toBe('0 50.27')
})

it('requests one new breakdown when changing to an idle session and drops a late previous result', async () => {
  const delayed = Promise.withResolvers<never>()
  const usage = contextUsageFromProto(create(ContextUsageSchema, { usedTokens: 500n, contextWindow: 1000n }))
  const contextUsage = vi.fn().mockReturnValueOnce(delayed.promise).mockResolvedValueOnce(usage)
  vi.stubGlobal('useSessionStore', () => ({ contextUsage, models: [], compacting: {} }))
  const first = createSessionState('first', { status: 'working' })
  wrapper = mount(ContextBreakdown, {
    props: { session: first },
    global: { mocks: { tt }, stubs: { UiButton: true, UiIcon: true } }
  })
  await wrapper.setProps({ session: createSessionState('second', { status: 'idle' }) })
  delayed.reject(new Error('obsolete'))
  await flushPromises()
  expect(contextUsage.mock.calls).toEqual([['first'], ['second']])
  expect(wrapper.find('[role=alert]').exists()).toBe(false)
  expect(wrapper.text()).toContain('50% used')
})
