<script setup lang="ts">
import type { TestProviderResponse } from '~/gen/harness/llm/v1/providers_pb'
import { errorText } from '~/lib/error'

// Settings > Search: where the WebSearch tool's results come from. The built-in SearXNG first (nothing to
// connect), then the search APIs the server offers as presets (connect with a key), then custom
// SearXNG-compatible instances. A connection is the user's own or, for admins who choose so, everyone's.
// Admins pick the default for everyone; each user may pick another provider for themselves. Keys are
// write-only; every change saves at once.
import { useProviderCatalog } from '~/composables/settings/useProviderCatalog'
import type { PresetView, ProviderView } from '~/lib/providers/types'
import { BUILTIN_SEARCH_ID } from '~/lib/providers/types'

const providersStore = useProvidersStore()
const { list, presets: presetList, loading, error, refresh: changed } = useProviderCatalog('search')

const presets = computed(() => presetList.value.presets.filter(p => p.group === 'search'))
const builtin = computed(() => presets.value.find(p => p.builtin))
const connectable = computed(() => presets.value.filter(p => !p.builtin))
const providers = computed(() => list.value.providers.filter(p => p.group === 'search'))
// A custom provider speaks SearXNG: it takes the SearXNG preset's options.
const searxngOptions = computed(() => presets.value.find(p => p.id === 'searxng-url')?.options ?? [])
const specsOf = (p: ProviderView, preset?: PresetView) => preset?.options ?? (p.type === 'searxng' ? searxngOptions.value : [])

// The built-in's own Test.
const state = ref<{ open?: boolean, failure?: string }>({})
const search = useSearchSettingsStore()
const builtinTest = ref<TestProviderResponse>()
const testingBuiltin = ref(false)
async function testBuiltin() {
  if (testingBuiltin.value) return
  state.value.failure = undefined
  builtinTest.value = undefined
  testingBuiltin.value = true
  try {
    builtinTest.value = await providersStore.testProvider({ providerId: BUILTIN_SEARCH_ID })
  } catch (e) {
    state.value.failure = errorText(e)
  } finally {
    testingBuiltin.value = false
  }
}
</script>

<template>
  <UiSettingsSection
    :title="tt('Search')"
    :description="tt('Choose where the agent looks for current information on the web.')"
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
    <SettingsLoader v-if="loading" />

    <SettingsProviderGroup
      v-else
      :error="error"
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
        <button
          type="button"
          class="set-row w-full text-left hover:bg-hover"
          aria-haspopup="dialog"
          @click="state.open = true"
        >
          <UiMonogram
            icon="search"
            :text="builtin.icon"
          />
          <span class="min-w-0 flex-1">
            <span class="block text-sm text-strong">{{ builtin.name }}</span>
            <span class="set-desc">{{ tt('Built in') }}</span>
          </span>
          <span
            v-if="search.effectiveProviderId === builtin.id"
            class="flex items-center gap-1.5 text-xs text-muted"
          ><span class="size-2 rounded-chip bg-accent" />{{ tt('In use') }}</span>
          <UiIcon
            name="right"
            :size="14"
            class="text-muted"
          />
        </button>
        <SettingsAddDialog
          v-if="state.open"
          :title="builtin.name"
          :error="state.failure || search.error"
          @close="state = {}"
        >
          <p class="set-sub">
            {{ builtin.description }}
          </p>
          <SettingsProviderChoice
            class="set-tile"
            :provider="builtin"
          />
          <p
            v-if="builtinTest"
            role="status"
            class="mt-3 text-xs"
            :class="builtinTest.ok ? 'text-ok' : 'text-bad'"
          >
            {{ builtinTest.message }}
          </p>
          <template #footer>
            <AppExternalLink
              v-if="builtin.docsUrl"
              :href="builtin.docsUrl"
              class="mr-auto"
            >
              {{ tt('Docs') }}
            </AppExternalLink>
            <UiButton
              size="md"
              :disabled="testingBuiltin"
              @click="testBuiltin"
            >
              {{ testingBuiltin ? tt('Testing…') : tt('Test connection') }}
            </UiButton>
          </template>
        </SettingsAddDialog>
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
