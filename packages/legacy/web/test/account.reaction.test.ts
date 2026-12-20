// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Reaction from '~/components/account/Reaction.vue'
import { tt } from '~~/modules/locales/runtime'

afterEach(() => vi.unstubAllGlobals())

function mountReaction(selected?: string) {
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('watch', watch)
  vi.stubGlobal('useState', () => ref({}))
  vi.stubGlobal('useToast', () => ({}))
  vi.stubGlobal('useSessionStore', () => ({}))
  return mount(Reaction, {
    props: { variant: 'message', selected },
    global: {
      mocks: { tt },
      stubs: { UPopover: { template: '<div><slot /><slot name="content" /></div>' }, UiIcon: true }
    }
  })
}

it('keeps the same control radius and footprint when a reaction replaces the button', () => {
  const trigger = mountReaction()
  const badge = mountReaction('❤')
  for (const element of [trigger.get('button'), badge.get('[role=img]')]) {
    expect(element.get('span').classes()).toContain('text-[11px]')
    expect(element.classes()).toEqual(expect.arrayContaining(['size-[26px]', 'rounded-control', 'leading-none']))
  }
  expect(badge.text()).toBe('❤️')
  trigger.unmount()
  badge.unmount()
})
