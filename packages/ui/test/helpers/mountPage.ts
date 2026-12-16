// Mounts the real Extensions page without Nuxt: its auto-imports become globals, its components are the real ones, and only the Nuxt UI
// popover (a portal) and the router are stand-ins.
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { useSessionStore } from '~/stores/session.store'
import type { SessionTransport } from '~~/modules/rpc/runtime/types'
import { useExtensionsStore } from '~/stores/extensions.store'
import * as vue from 'vue'
import { defineComponent, h, reactive, ref } from 'vue'
import { vi } from 'vitest'
import { tt } from '~~/modules/locales/runtime'

// Components call it at load as well as when they render.
;

(globalThis as Record<string, unknown>).tt = tt

/** Provide the page router and settings actions outside Nuxt. */
export function stubNuxtGlobals(services: { query: Record<string, string>, openSettings: (s: string) => void }) {
  for (const name of ['ref', 'computed', 'reactive', 'watch', 'onMounted', 'onBeforeUnmount', 'defineModel', 'nextTick', 'toRef', 'watchEffect'] as const) {
    vi.stubGlobal(name, (vue as Record<string, unknown>)[name])
  }
  const route = reactive({ query: services.query })
  vi.stubGlobal('useRoute', () => route)
  vi.stubGlobal('useRouter', () => ({
    replace: async (to: { query: Record<string, string> }) => {
      route.query = to.query
    },
    push: async (to: { query: Record<string, string> }) => {
      route.query = to.query
    }
  }))
  vi.stubGlobal('useExtensionsStore', useExtensionsStore)
  vi.stubGlobal('useSessionStore', useSessionStore)
  vi.stubGlobal('useSettingsModal', () => ({ open: services.openSettings }))
  vi.stubGlobal('useToast', () => ({ add: () => {} }))
  vi.stubGlobal('usePluginPane', () => ({ refresh: () => {} }))
  return route
}

// Popovers show their content once their trigger is clicked, in place.
const PopoverStub = defineComponent({
  props: { open: { type: Boolean, default: undefined } },
  emits: ['update:open'],
  setup(props, { slots, emit }) {
    const inner = ref(false)
    return () => {
      const shown = props.open ?? inner.value
      return h('div', {
        onClick: (e: Event) => {
          if ((e.target as Element).closest('[role=menu]')) return
          inner.value = !shown
          emit('update:open', !shown)
        }
      }, [slots.default?.({ open: shown }), shown ? slots.content?.() : null])
    }
  }
})

const components = import.meta.glob([
  '../../app/components/{extensions/*,page/Shell,page/RowMenu,settings/Link}.vue',
  '../../modules/ui/components/**/*.vue'
])
let registered: Record<string, unknown> | undefined

export async function loadComponents() {
  if (registered) return registered
  const out: Record<string, unknown> = {}
  for (const [path, load] of Object.entries(components)) {
    const domain = path.split('/').at(-2)!
    const prefix = path.includes('/modules/ui/') ? 'Ui' : domain.charAt(0).toUpperCase() + domain.slice(1)
    out[prefix + path.split('/').pop()!.replace('.vue', '')] = ((await load()) as { default: unknown }).default
  }
  registered = out
  return out
}

/**
 * @param transport Client backing the test window and all its domain stores.
 * @returns The mounted page after the initial catalog load.
 */
export async function mountExtensions(transport: SessionTransport) {
  const pinia = createPinia()
  useSessionStore(pinia).transport = vue.markRaw(transport)
  const registered = await loadComponents()
  const page = registered.ExtensionsPage as never
  const wrapper = mount(page, {
    attachTo: document.body,
    global: { plugins: [pinia], components: { ...registered, UPopover: PopoverStub } as never, stubs: { teleport: true }, mocks: { tt } }
  })
  await settle()
  return wrapper
}

export async function settle() {
  for (let i = 0; i < 5; i++) await flushPromises()
}
