// @vitest-environment happy-dom
// XH-28: one working sidebar control per state. On a narrow web tab the sidebar is a slide-over, opened by Sessions;
// "Show sidebar" only makes sense where the sidebar is a column (a wide tab, or the desktop app at any width).
import { mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PageHeader from '~/components/page/Header.vue'
import { tt } from '~~/modules/locales/runtime'

let desktop = false
let collapsedValue = false

vi.mock('~~/modules/platform/desktop', () => ({ isDesktop: () => desktop }))

const UiIconButton = defineComponent({
  props: { label: String, icon: String },
  setup: p => () => h('button', { 'aria-label': p.label })
})

let wrapper: VueWrapper | undefined

beforeEach(() => {
  desktop = false
  collapsedValue = false
  vi.stubGlobal('tt', tt)
  vi.stubGlobal('useState', (key: string, init: () => unknown) => key === 'sidebar-collapsed' ? ref(collapsedValue) : ref(init()))
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  vi.unstubAllGlobals()
})

function mountHeader() {
  wrapper = mount(PageHeader, {
    props: { title: 'Artifacts' },
    global: { stubs: { UiIconButton }, mocks: { tt } }
  })
  return wrapper
}

describe('the page header sidebar control', () => {
  it('keeps the dead show button off narrow screens', () => {
    collapsedValue = true
    const w = mountHeader()
    expect(w.find('[aria-label="Sessions"]').exists()).toBe(true)
    // Visible only from lg up, where the sidebar is a column again.
    expect(w.find('[aria-label="Show sidebar"]').classes()).toContain('max-lg:hidden')
  })

  it('shows the column button, and no slide-over button, in the desktop app', () => {
    desktop = true
    collapsedValue = true
    const w = mountHeader()
    expect(w.find('[aria-label="Show sidebar"]').classes()).not.toContain('max-lg:hidden')
    expect(w.find('[aria-label="Sessions"]').exists()).toBe(false)
  })

  it('offers only Sessions when the sidebar is open on a narrow screen', () => {
    const w = mountHeader()
    expect(w.find('[aria-label="Sessions"]').exists()).toBe(true)
    expect(w.find('[aria-label="Show sidebar"]').exists()).toBe(false)
  })
})
