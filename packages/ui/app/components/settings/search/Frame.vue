<script setup lang="ts">
import { errorText } from '~/lib/error'

// Settings > Search: where the WebSearch tool's results come from. The built-in SearXNG first (nothing to
// connect), then the search APIs the server offers as presets (connect with a key), then custom
// SearXNG-compatible instances. A connection is the user's own or, for admins who choose so, everyone's.
// Admins pick the default for everyone; each user may pick another provider for themselves. Keys are
// write-only; every change saves at once.
import type { PresetList, PresetView, ProviderList, ProviderView } from '~/lib/providers/types'
import { BUILTIN_SEARCH_ID } from '~/lib/providers/types'

const providersStore = useProvidersStore()
const list = ref<ProviderList>({ providers: [], types: [], canManageGlobal: false })
const presetList = ref<PresetList>({ presets: [], protocols: [] })
const loading = ref(true)
const error = ref('')

const search = useSearchSettingsStore()
watch(() => search.error, (message) => {
  if (message) error.value = message
})

async function load() {
  try {
    const [l, p] = await Promise.all([providersStore.list(), presetList.value.presets.length ? Promise.resolve(presetList.value) : providersStore.presets(), search.load()])
    list.value = l
    presetList.value = p
  } catch (e) {
    error.value = errorText(e)
  } finally {
    loading.value = false
  }
}
onMounted(load)

// After a change: the providers, and the choice (a removed or disabled provider falls back to the default).
async function changed() {
  error.value = ''
  await load()
}

const presets = computed(() => presetList.value.presets.filter(p => p.group === 'search'))
const builtin = computed(() => presets.value.find(p => p.builtin))
const connectable = computed(() => presets.value.filter(p => !p.builtin))
const providers = computed(() => list.value.providers.filter(p => p.group === 'search'))
// A custom provider speaks SearXNG: it takes the SearXNG preset's options.
const searxngOptions = computed(() => presets.value.find(p => p.id === 'searxng-url')?.options ?? [])
const specsOf = (p: ProviderView, preset?: PresetView) => preset?.options ?? (p.type === 'searxng' ? searxngOptions.value : [])

// The built-in's own Test.
const builtinTest = ref<{ ok: boolean, message: string } | null>(null)
const testingBuiltin = ref(false)
async function testBuiltin() {
  testingBuiltin.value = true
  try {
    builtinTest.value = await providersStore.test(BUILTIN_SEARCH_ID)
  } catch (e) {
    error.value = errorText(e)
  } finally {
    testingBuiltin.value = false
  }
}
</script>

<template>
  <UiSettingsSection
    :title="tt('Search')"
    :description="tt('Where web search results come from. The built-in SearXNG works without a key; connect a search API for better results. Admins choose the default for everyone; you can pick another one for yourself. Keys are stored encrypted and never shown again.')"
  >
    <UiNotice
      v-if="error"
      variant="error"
      appearance="outline"
      class="mb-3"
      :dismiss-label="tt('Dismiss')"
      @dismiss="error = ''"
    >
      {{ error }}
    </UiNotice>
    <p
      v-if="loading"
      class="m-0 py-4 text-[12.5px] text-muted"
    >
      {{ tt('Loading…') }}
    </p>

    <SettingsProviderGroup
      v-else
      group="search"
      :aria-label="tt('Search providers')"
      :presets="connectable"
      :providers="providers"
      :can-manage-global="list.canManageGlobal"
      :custom-description="tt('Any SearXNG-compatible instance: you set the name and URL.')"
      :refresh="changed"
      @error="error = $event"
    >
      <template
        v-if="builtin"
        #before
      >
        <div class="flex flex-col">
          <div class="flex items-center gap-3 px-3 py-2.5">
            <SettingsMonogram :text="builtin.icon" />
            <span class="flex min-w-0 flex-1 flex-col gap-0.5">
              <span class="flex items-center gap-2 text-[12.5px] text-strong">
                {{ builtin.name }}
                <span class="text-[11px] text-ok">{{ tt('ready') }}</span>
              </span>
              <span class="truncate text-[11.5px] text-muted">{{ builtin.description }}</span>
              <span
                v-if="builtinTest"
                role="status"
                class="text-[11.5px]"
                :class="builtinTest.ok ? 'text-ok' : 'text-bad'"
              >{{ builtinTest.message }}</span>
            </span>
            <SettingsLink
              v-if="builtin.docsUrl"
              :href="builtin.docsUrl"
              class="max-sm:hidden"
            >
              {{ tt('Docs') }}
            </SettingsLink>
            <UiButton
              size="sm"
              :disabled="testingBuiltin"
              @click="testBuiltin"
            >
              {{ testingBuiltin ? tt('Testing…') : tt('Test') }}
            </UiButton>
          </div>
          <SettingsProviderChoice :provider="builtin" />
        </div>
      </template>
      <template #card="{ provider, preset, fresh }">
        <SettingsSearchCard
          :provider="provider"
          :preset="preset"
          :specs="specsOf(provider, preset)"
          :auto-open="fresh"
          @changed="changed"
          @error="error = $event"
        />
      </template>
    </SettingsProviderGroup>
  </UiSettingsSection>
</template>
