// @vitest-environment happy-dom
// XH-57: the footer ring takes the colour of the most used limit, so a yellow or red limit is visible without
// opening the popup.
import { createPinia, setActivePinia } from 'pinia'
import { create } from '@bufbuild/protobuf'
import { mount, type VueWrapper } from '@vue/test-utils'
import { computed, onMounted, ref, watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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
        ComposerContext: true,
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
