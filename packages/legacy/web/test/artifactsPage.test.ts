// @vitest-environment happy-dom
// XH-25: the catalog's presets (Page builds, the rest wait), the search icon opening the artifacts context, artifacts
// opening in the session's browser pane, and a page preview when the server has one.
import { createPinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, defineComponent, h, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowReactive, watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import UiSplitHandle from '~~/modules/ui/components/layout/split-handle/SplitHandle.vue'
import UiEmpty from '~~/modules/ui/components/feedback/empty/Empty.vue'
import UiNotice from '~~/modules/ui/components/feedback/notice/Notice.vue'
import ArtifactsPane from '~/components/artifacts/Pane.vue'
import { createSessionState } from '~/lib/session/reducer'
import ArtifactsPreset from '~/components/artifacts/Preset.vue'
import ArtifactsActions from '~/components/artifacts/Actions.vue'
import ArtifactsPage from '~/components/artifacts/Page.vue'
import { useSessionLinks } from '~/composables/session/useSessionLinks'
import { useArtifactOpen } from '~/composables/navigation/useArtifactOpen'
import { ArtifactFilter, ArtifactKind, ArtifactVisibility } from '~/lib/library/types'
import { tt } from '~~/modules/locales/runtime'

let wrapper: VueWrapper | undefined
const external = vi.hoisted(() => vi.fn())
vi.mock('~~/modules/platform/desktop', async importOriginal => ({
  ...await importOriginal<typeof import('~~/modules/platform/desktop')>(),
  openExternal: external
}))
const openPane = vi.fn()
const openSearch = vi.fn()
const navigateTo = vi.fn()
const pushed = vi.fn()
const openArtifact = vi.fn(async ({ id }: { id: string }) => ({ url: `https://server.test/artifact/${id}?launch=once` }))
const openBrowser = vi.fn(async () => {})
const thumbUrl = 'data:image/png;base64,AAA'

const NOW = new Date().toISOString()
const artifact = (o: Record<string, unknown> = {}) => ({
  id: 'art_page',
  title: 'Report',
  kind: ArtifactKind.PAGE,
  visibility: ArtifactVisibility.PRIVATE,
  mine: true,
  updatedAt: NOW,
  current: { number: 1, ref: { size: 120n } },
  ...o
})

const route = reactive({ path: '/artifacts', query: {} as Record<string, unknown> })
const router = {
  push: pushed,
  replace: async (to: { query?: Record<string, unknown> }) => {
    route.query = to.query ?? {}
  }
}

let items: ReturnType<typeof artifact>[] = []
const api = {
  listArtifacts: vi.fn(async () => items),
  artifactUrl: vi.fn(async (id: string, opts?: { thumbnail?: boolean }) => opts?.thumbnail ? thumbUrl : `data:text/html,${id}`),
  setArtifactAccess: vi.fn(async (id: string, visibility: ArtifactVisibility) => artifact({ id, visibility })),
  setArtifactThumbnail: vi.fn(async (id: string, version: number) => artifact({ id, thumbnail: { sha256: `thumb-${id}` }, thumbnailVersion: version }))
}
const captureScreenshot = vi.fn(async () => ({ jpeg: new Uint8Array([0xff, 0xd8, 0xff]), width: 1280, height: 800 }))
const session = reactive({ meta: { id: 's1', remote: false, engine: 'harness' } })
const store = shallowReactive({
  account: { server: 'https://server.test' },
  current: session,
  connectionVersion: 1,
  currentId: 's1',
  transport: { library: () => api, rpc: () => ({ openArtifact, openBrowser, captureScreenshot }) }
})

const PageShell = defineComponent({
  setup(_, { slots }) {
    return () => h('section', slots.default?.())
  }
})
const UiIcon = defineComponent({
  props: { name: String },
  setup: p => () => h('i', { 'data-icon': p.name })
})
const UiIconButton = defineComponent({
  props: { label: String },
  emits: ['click'],
  setup: (p, { emit }) => () => h('button', { 'aria-label': p.label, 'onClick': () => emit('click') })
})
const BrowserPane = defineComponent({
  props: { session: Object, menu: String },
  setup: () => () => h('div', { class: 'browser-pane' })
})

vi.mock('~/stores/session.store', () => ({ useSessionStore: () => store }))

function mountPage() {
  wrapper = mount(ArtifactsPage, {
    props: { view: 'grid' },
    global: {
      plugins: [createPinia()],
      stubs: {
        UiSplitHandle,
        UiEmpty,
        UiNotice,
        PageShell,
        UiTabs: true,
        UiIcon,
        UiIconButton,
        ArtifactsActions,
        UiMenu: { template: '<section><slot /></section>' },
        UiMenuItem: { template: '<button><slot /></button>' },
        UiModal: { template: '<form><slot /></form>' },
        UiInput: true,
        UiButton: true,
        ArtifactsPreset,
        BrowserPane
      },
      mocks: { tt }
    }
  })
  return wrapper
}

beforeEach(() => {
  items = []
  for (const [name, fn] of Object.entries({ computed, h, onMounted, onBeforeUnmount, watch })) vi.stubGlobal(name, fn)
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('reactive', reactive)
  vi.stubGlobal('nextTick', nextTick)
  vi.stubGlobal('tt', tt)
  vi.stubGlobal('useToast', () => ({ add: vi.fn() }))
  vi.stubGlobal('useSessionStore', () => store)
  vi.stubGlobal('useRoute', () => route)
  vi.stubGlobal('useRouter', () => router)
  vi.stubGlobal('usePanes', () => ({ openPane, closePane: vi.fn(), isOpen: () => false }))
  vi.stubGlobal('useSearch', () => ({ openSearch }))
  vi.stubGlobal('useArtifactOpen', useArtifactOpen)
  vi.stubGlobal('navigateTo', navigateTo)
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  route.query = {}
})

describe('the artifacts catalog', () => {
  it('explains an empty catalog after loading', async () => {
    const page = mountPage()
    await flushPromises()
    expect(page.getComponent(UiEmpty).text()).toContain('Nothing published yet.')
  })

  it('offers Page and names the shapes that are still coming', () => {
    const page = mountPage()
    const presets = page.findAll('[data-preset]')
    expect(presets[0]!.element.parentElement!.classList.contains('@4xl:grid-cols-6')).toBe(true)
    for (const preset of presets) expect(preset.get('span').classes()).toContain('rounded-box')
    expect(presets.map(p => p.attributes('data-preset'))).toEqual(['page', 'docs', 'sheets', 'slides', 'design', 'dashboard'])
    for (const preset of presets) {
      const drawing = preset.get('svg')
      expect(drawing.attributes('aria-hidden')).toBe('true')
      expect(drawing.attributes('viewBox')).toBe('0 0 320 174')
      expect(drawing.attributes('stroke-width')).toBe('2.3')
      expect(drawing.find('path').exists()).toBe(true)
    }
    expect(page.findAll('[data-preset="sheets"] rect').length).toBeGreaterThan(1)
    expect(presets[0]!.attributes('disabled')).toBeUndefined()
    for (const p of presets.slice(1)) expect(p.attributes('disabled')).toBeDefined()
    expect(page.find('[data-preset="docs"]').text()).toContain(tt('soon'))
  })

  it('starts a session with the artifact command ready for what to build', async () => {
    const page = mountPage()
    await page.find('[data-preset="page"]').trigger('click')
    expect(navigateTo).toHaveBeenCalledWith({ path: '/', query: { new: '1', draft: '/artifact page ' } })
    await page.find('[data-preset="docs"]').trigger('click')
    expect(navigateTo).toHaveBeenCalledTimes(1)
  })

  it('opens the global search on the artifacts context', async () => {
    const page = mountPage()
    await page.find('[aria-label="Search artifacts"]').trigger('click')
    expect(openSearch).toHaveBeenCalledWith('artifacts')
  })

  it('keeps a narrow preview over the catalog without a resize handle', async () => {
    vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: false }))
    vi.stubGlobal('usePanes', () => ({ isOpen: () => true }))
    const page = mountPage()
    await flushPromises()
    expect(page.find('[role="separator"]').exists()).toBe(false)
    expect(page.get('.browser-pane').element.parentElement!.classList.contains('fixed')).toBe(true)
  })

  it('keeps the browser tabs above the draggable page header', async () => {
    vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: true }))
    vi.stubGlobal('usePanes', () => ({ isOpen: () => true }))
    const page = mountPage()
    await flushPromises()
    expect(page.find('[role="separator"]').exists()).toBe(true)
    const pane = page.get('.browser-pane').element.parentElement!
    expect(pane.classList.contains('relative')).toBe(true)
    expect(pane.classList.contains('z-20')).toBe(true)
  })

  it('fits one to three cards to the catalog width independently of the window', async () => {
    items = [artifact()]
    const page = mountPage()
    await flushPromises()
    const grid = page.get('[data-artifact="art_page"]').element.closest('.grid')!
    expect(grid.parentElement?.classList.contains('@container')).toBe(true)
    expect([...grid.classList]).toEqual(expect.arrayContaining(['grid-cols-1', '@xl:grid-cols-2', '@4xl:grid-cols-3']))
  })

  it('offers card actions by ownership and changes access without opening the artifact', async () => {
    items = [artifact({ shareUrl: 'https://server.test/view' }), artifact({ id: 'other', mine: false })]
    const page = mountPage()
    await flushPromises()
    const [mine, shared] = page.findAllComponents(ArtifactsActions)
    expect(mine!.text()).toContain('Rename')
    expect(mine!.text()).toContain('Copy link')
    expect(shared!.text()).toContain('Download')
    expect(shared!.text()).not.toMatch(/Rename|Delete|Public/)
    await mine!.findAll('button').find(button => button.text() === 'Public')!.trigger('click')
    await flushPromises()
    expect(api.setArtifactAccess).toHaveBeenCalledExactlyOnceWith('art_page', ArtifactVisibility.PUBLIC, false)
    expect(openArtifact).not.toHaveBeenCalled()
    expect(api.listArtifacts).toHaveBeenCalledTimes(2)
  })

  it.each(['/artifact/art_page', 'https://server.test/artifact/art_page'])('authorizes a chat link before opening %s in the pane', async (href) => {
    mountPage()
    const click = new MouseEvent('click', { cancelable: true })
    await useSessionLinks()(click, href)
    expect(click.defaultPrevented).toBe(true)
    expect(openArtifact).toHaveBeenCalledExactlyOnceWith({ id: 'art_page' })
    expect(openBrowser).toHaveBeenCalledWith({
      sessionId: 's1', url: expect.stringMatching(/^https:\/\/server\.test\/artifact\/art_page\?launch=once#harness-theme=.*&ask=/)
    })
  })

  it('opens an artifact in the session browser pane', async () => {
    items = [artifact()]
    const page = mountPage()
    await flushPromises()
    await page.find('[data-artifact="art_page"]').trigger('click')
    await flushPromises()
    expect(openArtifact).toHaveBeenCalledWith({ id: 'art_page' })
    expect(openBrowser).toHaveBeenCalledWith({
      sessionId: 's1', url: expect.stringMatching(/^https:\/\/server\.test\/artifact\/art_page\?launch=once#harness-theme=scheme=dark&/)
    })
    expect(openPane).toHaveBeenCalledWith('browser')
    expect(pushed).not.toHaveBeenCalled()
  })

  it('forces an external launch from the card menu even with a local session', async () => {
    items = [artifact()]
    const page = mountPage()
    await flushPromises()
    await page.getComponent(ArtifactsActions).findAll('button').find(b => b.text() === 'Open in external browser')!.trigger('click')
    await flushPromises()
    expect(external).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^https:\/\/server\.test\/artifact\/art_page\?launch=once#harness-theme=scheme=dark&/))
    expect(external.mock.calls[0]?.[0]).not.toContain('&ask=')
    expect(openBrowser).not.toHaveBeenCalled()
  })

  it('renews a consumed ticket on browser failure and clears legacy deep links', async () => {
    route.query = { id: 'a', other: 'keep' }
    openBrowser.mockRejectedValueOnce(new Error('Unavailable'))
    openArtifact.mockResolvedValueOnce({ url: 'https://server.test/first' })
    mountPage()
    await flushPromises()
    expect(external).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^https:\/\/server\.test\/artifact\/a\?launch=once#harness-theme=scheme=dark&/))
    expect(route.query).toEqual({ other: 'keep', id: undefined })
    expect(openPane).not.toHaveBeenCalled()
  })

  it('shows a page preview when one was taken, and the icon while there is none', async () => {
    items = [artifact({ thumbnail: { sha256: 'abc' } }), artifact({ id: 'art_bare', title: 'Plain', kind: ArtifactKind.MARKDOWN })]
    const page = mountPage()
    await flushPromises()
    expect(api.artifactUrl).toHaveBeenCalledWith('art_page', { thumbnail: true })
    const img = page.findAll('img')
    expect(img).toHaveLength(1)
    expect(img[0]!.attributes('src')).toBe(thumbUrl)
    await img[0]!.trigger('error')
    expect(page.find('img').exists()).toBe(false)
    expect(page.get('[data-artifact="art_page"]').find('i').exists()).toBe(true)
    expect(page.find('[data-artifact="art_bare"]').find('i').exists()).toBe(true)
  })

  it('recaptures a broken stored preview once without looping on image errors', async () => {
    items = [artifact({ thumbnail: { sha256: 'lost' }, thumbnailVersion: 1 })]
    const page = mountPage()
    await flushPromises()
    expect(captureScreenshot).not.toHaveBeenCalled()
    await page.get('img').trigger('error')
    await flushPromises()
    expect(captureScreenshot).toHaveBeenCalledOnce()
    await page.get('img').trigger('error')
    await flushPromises()
    expect(captureScreenshot).toHaveBeenCalledOnce()
    expect(page.find('img').exists()).toBe(false)
    await page.get('[aria-label="Try again"]').trigger('click')
    await flushPromises()
    expect(captureScreenshot).toHaveBeenCalledTimes(2)
    expect(page.find('img').exists()).toBe(true)
  })

  it('takes a preview of a page whose picture is missing, and shows it', async () => {
    items = [artifact()]
    const page = mountPage()
    await flushPromises()
    expect(captureScreenshot).toHaveBeenCalledWith({ url: 'data:text/html,art_page' })
    expect(api.setArtifactThumbnail).toHaveBeenCalledWith('art_page', 1, new Uint8Array([0xff, 0xd8, 0xff]))
    await flushPromises()
    expect(page.find('[data-artifact="art_page"] img').attributes('src')).toBe(thumbUrl)
  })
})

it('keeps server order, ignores late session results and only opens a browser on demand', async () => {
  const late = Promise.withResolvers<typeof items>()
  api.listArtifacts.mockReturnValueOnce(late.promise)
  const pane = mount(ArtifactsPane, {
    props: { session: createSessionState('first') },
    global: {
      plugins: [createPinia()],
      mocks: { tt },
      stubs: {
        UiPanel: { template: '<section><slot /></section>' },
        UiIcon, UiNotice
      }
    }
  })
  wrapper = pane
  expect(pane.text()).not.toContain('published nothing')
  items = [artifact({ id: 'z', title: 'Zed' }), artifact({ id: 'a', title: 'Ada' })]
  await pane.setProps({ session: createSessionState('current') })
  await flushPromises()
  expect(api.listArtifacts).toHaveBeenLastCalledWith({ filter: ArtifactFilter.MINE, sessionId: 'current' })
  late.resolve([artifact({ id: 'stale' })])
  await flushPromises()
  const rows = pane.findAll('button')
  expect(rows.map(row => row.text().slice(0, 3))).toEqual(['Zed', 'Ada'])
  await rows[0]!.trigger('click')
  await flushPromises()
  expect(openArtifact).toHaveBeenCalledExactlyOnceWith({ id: 'z' })
  items = [artifact({ id: 'only' })]
  await pane.setProps({ session: createSessionState('next') })
  await flushPromises()
  expect(pane.get('button').text()).toContain('Report')
  expect(openArtifact).toHaveBeenCalledOnce()
  session.meta.remote = true
  try {
    await pane.get('button').trigger('click')
    await flushPromises()
    expect(external).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^https:\/\/server\.test\/artifact\/only\?launch=once#harness-theme=scheme=dark&/))
  } finally {
    session.meta.remote = false
  }
})

it('shares a pending preview across filters and keeps the latest catalog metadata', async () => {
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof captureScreenshot>>>()
  captureScreenshot.mockReturnValueOnce(pending.promise)
  items = [artifact()]
  const page = mountPage()
  await flushPromises()
  items = [artifact({ title: 'New title' }), artifact({ id: 'second' })]
  page.getComponent({ name: 'UiTabs' }).vm.$emit('update:modelValue', ArtifactFilter.MINE)
  await flushPromises()
  expect(api.listArtifacts).toHaveBeenLastCalledWith({ filter: ArtifactFilter.MINE })
  expect(captureScreenshot).toHaveBeenCalledOnce()
  pending.resolve({ jpeg: new Uint8Array([1]), width: 1, height: 1 })
  await flushPromises()
  expect(captureScreenshot).toHaveBeenCalledTimes(2)
  expect(page.get('[data-artifact="art_page"]').text()).toContain('New title')
  expect(page.get('[data-artifact="art_page"] img').attributes('src')).toBe(thumbUrl)
})

it('shows a new thumbnail ticket when the same page publishes a new version', async () => {
  const pageVersion = (number: number) => artifact({ current: { number }, thumbnail: { sha256: String(number) }, thumbnailVersion: number })
  items = [pageVersion(1)]
  const page = mountPage()
  await flushPromises()
  expect(page.get('[data-artifact="art_page"] img').attributes('src')).toBe(thumbUrl)
  items = [pageVersion(2)]
  api.artifactUrl.mockResolvedValueOnce('second.png')
  page.getComponent({ name: 'UiTabs' }).vm.$emit('update:modelValue', ArtifactFilter.MINE)
  await flushPromises()
  expect(page.get('[data-artifact="art_page"] img').attributes('src')).toBe('second.png')
  await page.setProps({ view: 'list' })
  expect(page.get('[data-artifact="art_page"] img').attributes('src')).toBe('second.png')
  await page.get('[data-artifact="art_page"]').trigger('click')
  expect(openArtifact).toHaveBeenLastCalledWith({ id: 'art_page' })
})

it('starts captures on a new connection without waiting for the old browser', async () => {
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof captureScreenshot>>>()
  captureScreenshot.mockReturnValueOnce(pending.promise)
  items = [artifact()]
  const page = mountPage()
  await flushPromises()
  store.transport = { ...store.transport }
  store.connectionVersion++
  await flushPromises()
  expect(captureScreenshot).toHaveBeenCalledTimes(2)
  expect(page.get('[data-artifact="art_page"] img').attributes('src')).toBe(thumbUrl)
  pending.resolve({ jpeg: new Uint8Array([1]), width: 1, height: 1 })
  await flushPromises()
  expect(api.setArtifactThumbnail).toHaveBeenCalledOnce()
})
