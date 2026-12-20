// @vitest-environment happy-dom
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { computed, nextTick, reactive, ref, resolveComponent } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import SidebarNav from '~/components/app/SidebarNav.vue'
import Sidebar from '~/components/app/Sidebar.vue'
import { tt } from '~~/modules/locales/runtime'

const connection = reactive({ version: 1 })
vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => connection }))
vi.mock('~~/modules/platform/desktop', () => ({ isDesktop: () => false }))
vi.mock('~/composables/issues/useFolderProjects', () => ({
  useFolderProjects: () => ({ resolveProject: () => undefined })
}))
vi.mock('~/composables/session/useSidebarSections', () => ({
  useSidebarSections: () => ({
    drag: { marker: ref() },
    groupDrag: { marker: ref(), moving: ref() },
    grouping: ref('directory'),
    sections: [{ key: 'group', name: 'Project', cwd: '/project', folders: [], rows: [{ depth: 0, session: { meta: { id: 'same', title: 'Original' } } }] }, { key: 'chats', name: 'Chats', chats: true, cwd: '', folders: [], rows: [] }]
  })
}))

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

function menuStub(id: string) {
  return {
    props: ['open'],
    template: `<button id="${id}" :aria-expanded="open" @click.stop="$emit('update:open', true)" @blur="$emit('update:open', false)" />`
  }
}

function setup() {
  let refresh = () => {}
  const router = {
    options: { history: { state: { back: '/', forward: '' } } },
    afterEach: (listener: () => void) => {
      refresh = listener
      return vi.fn()
    },
    back: vi.fn(), forward: vi.fn()
  }
  const open = ref(true)
  const navigate = vi.fn()
  const openSearch = vi.fn()
  const store = { childrenOf: () => [], rename: vi.fn(), quietly: vi.fn(), open: vi.fn() }
  for (const [key, value] of Object.entries({
    ref, computed, nextTick, resolveComponent, tt,
    useState: (name: string) => name === 'sidebar-open' ? open : ref(false),
    useSessionStore: () => store,
    useRouter: () => router,
    useRoute: () => ({ path: '/issues', query: {} }),
    navigateTo: navigate,
    useSettingsModal: () => ({ isOpen: ref(false) }),
    useSearch: () => ({ openSearch }),
    useToast: () => ({}),
    useAppUpdate: () => ({ phase: ref('idle') })
  })) vi.stubGlobal(key, value)
  const wrapper = mount(Sidebar, {
    global: {
      mocks: { tt },
      stubs: {
        UDashboardSidebar: { template: '<aside><slot /><footer><slot name="footer" /></footer></aside>' },
        NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' }, UiMenu: { template: '<div><slot /></div>' }, UiMenuItem: { props: ['value'], template: '<div data-menu-item><slot />{{ value }}</div>' }, UiIcon: true, UiKeys: true, UiIconButton: { props: ['label'], template: '<button :aria-label="label" />' },
        AppBuild: true, AccountMenu: true, AccountServer: true, UiWordmark: true, UiMark: true,
        SessionGroupMenu: menuStub('folder'),
        SessionMenu: menuStub('session')
      }
    }
  })
  return { wrapper, store, open, navigate, openSearch, router, refresh }
}

it('keeps the desktop More menu and hides only Scheduled on the server', async () => {
  const { wrapper } = setup()
  expect(wrapper.get('a[href="/scheduled"]').text()).toBe('Scheduled')
  const nav = mount(SidebarNav, {
    props: { serverOnly: true },
    global: {
      mocks: { tt },
      stubs: {
        NuxtLink: { template: '<a><slot /></a>' },
        UiMenu: { template: '<div><slot name="trigger" /><slot /></div>' },
        UiMenuItem: { template: '<button data-menu-item><slot /></button>' },
        UiIcon: true, UiKeys: true
      }
    }
  })
  expect(nav.findAll('a').map(link => link.text())).toEqual(['Artifacts', 'Extensions'])
  expect(nav.get('[data-sidebar-more]').text()).toBe('More')
  const items = nav.findAll('[data-menu-item]')
  expect(items.map(item => item.text())).toEqual(['Inbox', 'Issues', 'Knowledge'])
  await items[0]!.trigger('click')
  expect(nav.emitted('navigate')).toEqual([['inbox']])
})

it('shows Artifacts without a beta badge', () => {
  const { wrapper } = setup()
  expect(wrapper.get('a[href="/artifacts"]').text()).toBe('Artifacts')
})

it('shows Inbox without the beta badge and keeps it on experimental pages', () => {
  const { wrapper } = setup()
  expect(wrapper.findAll('[data-menu-item]').map(item => item.text())).toEqual(['Inbox', 'IssuesBeta', 'KnowledgeBeta'])
})

it('retires an inline rename before the same session ID appears on another connection', async () => {
  const { wrapper, store } = setup()
  await wrapper.get('[data-depth]').trigger('dblclick')
  const input = wrapper.get('[data-rename]')
  await input.setValue('Old draft')
  connection.version++
  await input.trigger('blur')
  expect(store.rename).not.toHaveBeenCalled()
  expect(wrapper.find('[data-rename]').exists()).toBe(false)
})

it('commits once on Enter and discards a replacement draft on Escape', async () => {
  const { wrapper, store } = setup()
  await wrapper.get('[data-depth]').trigger('dblclick')
  const input = wrapper.get('[data-rename]')
  await input.setValue('New title')
  await input.trigger('keydown', { key: 'Enter' })
  await wrapper.get('[data-depth]').trigger('dblclick')
  await wrapper.get('[data-rename]').trigger('keydown', { key: 'Escape' })
  expect(store.rename).toHaveBeenCalledExactlyOnceWith('same', 'New title')
})

it('closes the overlay and starts a new session in the chosen folder', async () => {
  const { wrapper, open, navigate } = setup()
  await wrapper.get('[aria-label="New session in Project"]').trigger('click')
  expect(open.value).toBe(false)
  expect(navigate).toHaveBeenCalledWith({ path: '/', query: { new: '1', cwd: '/project' } })
})

it('gives the row menu to a single session or folder at a time', async () => {
  const { wrapper } = setup()
  const session = wrapper.get('#session')
  const folder = wrapper.get('#folder')
  await wrapper.get('section [aria-expanded]').trigger('contextmenu')
  expect(folder.attributes('aria-expanded')).toBe('true')
  await wrapper.get('[data-depth]').trigger('contextmenu')
  expect(folder.attributes('aria-expanded')).toBe('false')
  await folder.trigger('blur')
  expect(session.attributes('aria-expanded')).toBe('true')
  await folder.trigger('click')
  expect(session.attributes('aria-expanded')).toBe('false')
})

it('requests an explicitly empty directory from the Chats header', async () => {
  const { wrapper, navigate } = setup()
  await wrapper.get('section [aria-label="New session without a folder"]').trigger('click')
  expect(navigate).toHaveBeenCalledWith({ path: '/', query: { new: '1', cwd: '' } })
})

it('keeps search in the header and puts the server next to settings', async () => {
  const { wrapper, open, openSearch } = setup()
  expect(wrapper.get('aside').attributes('min-size')).toBe('220')
  expect(wrapper.get('ui-wordmark-stub').classes()).toEqual(expect.arrayContaining(['h-3', 'w-auto']))
  expect(wrapper.get('ui-mark-stub').attributes('width')).toBe('18')
  const search = wrapper.get('[aria-label="Search"]')
  expect(wrapper.get('footer account-server-stub').element.nextElementSibling).toBe(wrapper.get('[aria-label="Settings"]').element)
  expect(search.element.closest('footer')).toBeNull()
  await search.trigger('click')
  expect(openSearch).toHaveBeenCalledOnce()
  expect(open.value).toBe(false)
})

it.each(['Directory', 'Project', 'None'])('only shows grouping controls in the %s history header', async (mode) => {
  const { wrapper } = setup()
  await wrapper.get(`[aria-label="${mode}"]`).trigger('click')
  const header = wrapper.get('[aria-label="None"]').element.parentElement!
  expect(header.querySelectorAll('button')).toHaveLength(3)
  expect(header.querySelector('[aria-label="New session without a folder"]')).toBeNull()
})

it('keeps the toggle first and follows available router history in both directions', async () => {
  const { wrapper, router, refresh } = setup()
  const toggle = wrapper.get('[aria-label="Toggle sidebar"]')
  expect(toggle.element.previousElementSibling).toBeNull()
  const back = wrapper.get('[aria-label="Back"]')
  const forward = wrapper.get('[aria-label="Forward"]')
  expect(forward.attributes('disabled')).toBeDefined()
  await back.trigger('click')
  expect(router.back).toHaveBeenCalledOnce()
  router.options.history.state = { back: '', forward: '/issues' }
  refresh()
  await nextTick()
  expect(back.attributes('disabled')).toBeDefined()
  await forward.trigger('click')
  expect(router.forward).toHaveBeenCalledOnce()
})
