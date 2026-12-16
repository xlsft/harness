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
const sidebarOpen = ref(false)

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
  sidebarOpen.value = false
  vi.stubGlobal('useState', (key: string) => key === 'sidebar-collapsed' ? ref(collapsedValue) : sidebarOpen)
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  vi.unstubAllGlobals()
})

function mountHeader() {
  wrapper = mount(PageHeader, {
    props: { title: 'Artifacts' },
    global: { stubs: { UiIconButton, AppBuild: true }, mocks: { tt } }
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
    expect(w.get('[aria-label="Show sidebar"]').element.nextElementSibling?.tagName).toBe('APP-BUILD-STUB')
  })

  it('keeps the session actions beside the sidebar toggle and restores the window inset', async () => {
    desktop = true
    collapsedValue = true
    wrapper = mount(PageHeader, {
      props: { title: 'Fallback', bordered: true },
      slots: { default: '<h1>My session</h1><button>Tools</button>' },
      global: { stubs: { UiIconButton, AppBuild: true }, mocks: { tt } }
    })
    expect(wrapper.classes()).toEqual(expect.arrayContaining(['pl-[92px]', 'border-default']))
    expect(wrapper.text()).toBe('My sessionTools')
    await wrapper.get('[aria-label="Show sidebar"]').trigger('click')
    expect(wrapper.classes()).toContain('max-lg:pl-[92px]')
    expect(wrapper.find('[aria-label="Show sidebar"]').exists()).toBe(false)
    expect(wrapper.get('h1').text()).toBe('My session')
  })

  it('opens the overlay from Sessions on a narrow screen', async () => {
    const w = mountHeader()
    expect(w.find('[aria-label="Sessions"]').exists()).toBe(true)
    expect(w.find('[aria-label="Show sidebar"]').exists()).toBe(false)
    expect(w.text()).toBe('Artifacts')
    await w.get('[aria-label="Sessions"]').trigger('click')
    expect(sidebarOpen.value).toBe(true)
  })
})

it('reserves native window space in full screen and follows the sidebar for a plain title', async () => {
  desktop = true
  wrapper = mount(PageHeader, {
    props: { navigation: 'back', bordered: true },
    slots: { default: '<h1>Title</h1>' },
    global: { stubs: { UiIconButton, AppBuild: true }, mocks: { tt } }
  })
  expect(wrapper.classes()).toContain('pl-[92px]')
  expect(wrapper.get('button').attributes('aria-label')).toBe('Back')
  await wrapper.setProps({ navigation: 'none' })
  expect(wrapper.classes()).toContain('max-lg:pl-[92px]')
  expect(wrapper.find('button').exists()).toBe(false)
  expect(wrapper.get('h1').text()).toBe('Title')
})
