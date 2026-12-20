<script setup lang="ts">
import type { SubscriptionProvider } from '~/gen/harness/agent/v1/localmodels_pb'
import { PLAN_LOGOS } from '~/lib/providers/subscriptions'
import { errorText } from '~/lib/error'
import { requiresGlobalScope, type PresetView, type ProviderDraft, type ProviderGroupName, type ProviderView } from '~/lib/providers/types'

const props = defineProps<{
  error?: string
  device?: boolean
  group: ProviderGroupName
  presets: PresetView[]
  providers: ProviderView[]
  canManageGlobal: boolean
  extraLabel?: string
  customDescription: string
  refresh: () => void | Promise<void>
}>()
const emit = defineEmits<{ close: [], error: [message: string] }>()
defineSlots<{
  count?(props: { id: string }): unknown
  extra?(props: { close: () => void }): unknown
  before?(): unknown
  rows?(): unknown
  custom?(props: { busy: boolean, create: (draft: ProviderDraft) => Promise<void>, cancel: () => void }): unknown
  card(props: { provider: ProviderView, preset?: PresetView, fresh: boolean, close: () => void }): unknown
}>()

const store = useProvidersStore()
const state = ref<{
  agent?: string
  tab?: 'api' | 'subscriptions' | 'local' | 'acp'
  error?: string
  adding?: boolean
  query?: string
  preset?: PresetView
  plan?: SubscriptionProvider
  shared?: boolean
  custom?: boolean
  busy?: boolean
  expanded?: string
  fresh?: string
}>({})

watch(() => state.value.expanded, (id, previous) => {
  if (previous && previous !== id) emit('close')
})

async function create(draft: ProviderDraft) {
  if (state.value.busy) return
  state.value.error = undefined
  state.value.busy = true
  try {
    const provider = await store.create(draft)
    state.value = { fresh: provider.id, expanded: provider.id, busy: true }
    await props.refresh()
  } catch (cause) {
    if (state.value.adding) state.value.error = errorText(cause)
    else emit('error', errorText(cause))
  } finally {
    state.value.busy = undefined
  }
}

function cancel() {
  if (!state.value.busy) state.value = { expanded: state.value.expanded, fresh: state.value.fresh }
}

const tabs = [
  { value: 'api', label: tt('API providers') },
  { value: 'subscriptions', label: tt('Subscriptions') },
  { value: 'local', label: tt('Local providers') },
  { value: 'acp', label: tt('ACP providers') }
] as const

const canAdd = computed<boolean>(() => props.group !== 'classifier' || props.canManageGlobal)
const entries = computed(() => {
  const presets = new Map(props.presets.map(preset => [preset.id, preset]))
  const rows = props.providers.map(provider => ({ provider, preset: presets.get(provider.presetId) }))
  const index = rows.findIndex(row => row.provider.id === state.value.fresh)
  if (index > 0) rows.unshift(...rows.splice(index, 1))
  return rows
})
const showExtra = computed(() => props.extraLabel?.toLowerCase().includes(state.value.query?.trim().toLowerCase() ?? ''))
const available = computed<PresetView[]>(() => {
  const query = state.value.query?.trim().toLowerCase()
  return props.presets.filter((preset) => {
    if (props.group === 'llm' && preset.billing === 'plan') return false
    if (query && ![preset.name, preset.description, preset.type].join(' ').toLowerCase().includes(query)) return false
    const used = props.providers.filter(provider => provider.presetId === preset.id)
    const personal = !requiresGlobalScope(preset) && !used.some(provider => provider.scope === 'personal')
    const shared = props.canManageGlobal && !used.some(provider => provider.scope === 'global')
    return personal || shared
  })
})
</script>

<template>
  <section class="mt-2 mb-6 flex flex-col gap-3">
    <div class="flex items-center justify-between gap-3">
      <div>
        <h3 class="text-[13px] font-semibold text-strong">
          {{ tt('Providers') }}
        </h3>
        <p class="set-desc mt-1">
          {{ group === 'llm' || group === 'image' ? tt('Open a provider to manage its models, keys and connection.') : group === 'classifier' ? tt('Pick a reviewer for yourself or set a server default.') : tt('Connect a search service or use the built-in option.') }}
        </p>
      </div>
      <UiButton
        v-if="canAdd"
        size="md"
        @click="state.adding = true"
      >
        <UiIcon
          name="plus"
          :size="14"
        />
        {{ tt('Add provider') }}
      </UiButton>
    </div>
    <UiModal
      v-if="canAdd && state.adding"
      open
      appear
      :label="tt('Add provider')"
      data-settings-controls
      class="max-h-full w-[min(560px,100%)] overflow-hidden bg-default"
      :class="{ 'h-[min(620px,85vh)]': group === 'llm' && !state.preset && !state.custom && !state.plan }"
      @dismiss="cancel"
    >
      <div class="dialog-head">
        <UiIconButton
          v-if="state.preset || state.custom || state.plan"
          icon="arrow-left"
          :label="tt('Back')"
          :disabled="state.busy"
          @click="state = { adding: true, tab: state.tab, expanded: state.expanded, fresh: state.fresh, query: state.query }"
        />
        <h3 class="dialog-title">
          {{ tt('Add provider') }}
        </h3>
        <UiIconButton
          icon="close"
          kbd="esc"
          :label="tt('Close')"
          :disabled="state.busy"
          @click="cancel"
        />
      </div>
      <div class="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <p
          v-if="state.error"
          role="alert"
          class="p-3 text-xs text-bad"
        >
          {{ state.error }}
        </p>
        <template v-if="state.preset || state.custom || state.plan">
          <div class="flex items-center gap-3 px-5 py-4">
            <UiMonogram
              :text="state.plan ? PLAN_LOGOS[state.plan.id] : state.preset?.icon"
              :icon="state.custom ? 'plus' : 'box'"
            />
            <div class="min-w-0 flex-1">
              <h4 class="text-sm font-medium text-strong">
                {{ state.plan?.name ?? state.preset?.name ?? tt('Custom provider') }}
              </h4>
              <p class="set-desc">
                <template v-if="state.plan">
                  {{ state.shared ? tt('Share with everyone on this server') : device ? tt('Personal key · This device only') : tt('Only you') }}
                </template>
                <template v-else>
                  {{ state.preset?.description ?? customDescription }}
                </template>
              </p>
            </div>
            <AppExternalLink
              v-if="state.preset?.docsUrl"
              :href="state.preset.docsUrl"
            >
              {{ tt('Docs') }}
            </AppExternalLink>
          </div>
          <SettingsModelsPlanKey
            v-if="state.plan"
            v-model:shared="state.shared"
            :plan="state.plan"
            :server-only="!device"
            :busy="!!state.busy"
            :can-manage-global="canManageGlobal"
            :presets="presets"
            :providers="providers"
            @create="create"
            @cancel="state.plan = undefined; state.shared = undefined; state.error = undefined"
          />
          <SettingsProviderConnect
            v-else-if="state.preset"
            :preset="state.preset"
            :can-manage-global="canManageGlobal"
            :occupied="providers.find(provider => provider.presetId === state.preset?.id)?.scope"
            :busy="!!state.busy"
            @submit="create"
            @cancel="cancel"
          />
          <slot
            v-else
            name="custom"
            :busy="!!state.busy"
            :create="create"
            :cancel="cancel"
          >
            <SettingsProviderConnect
              :can-manage-global="canManageGlobal"
              :busy="!!state.busy"
              @submit="create"
              @cancel="cancel"
            />
          </slot>
        </template>
        <template v-else>
          <UiTabs
            v-if="group === 'llm'"
            :model-value="state.tab ?? 'api'"
            :tabs="device ? tabs : tabs.slice(0, 2)"
            :label="tt('Provider type')"
            class="overflow-x-auto px-5 pt-4"
            @update:model-value="state.agent = undefined; state.tab = $event"
          />
          <SettingsModelsSubscriptions
            v-if="state.tab === 'subscriptions'"
            :server-only="!device"
            :presets="presets"
            :providers="providers"
            @edit="state.plan = $event"
            @copilot="state.agent = 'github-copilot-cli'; state.tab = 'acp'"
          />
          <SettingsModelsLocal v-else-if="device && state.tab === 'local'" />
          <SettingsModelsAcp
            v-else-if="device && state.tab === 'acp'"
            :agent-id="state.agent"
          />
          <template v-else>
            <SettingsProviderFilter
              v-model="state.query"
              :refreshable="device"
              @refresh="refresh"
            />
            <div
              class="min-h-0 flex-1 overflow-y-auto px-3 pb-2"
              :class="{ 'max-h-[42vh]': !device }"
            >
              <SettingsProviderEntry
                v-for="preset in available"
                :key="preset.id"
                :name="preset.name"
                :logo="preset.icon"
                @click="state.preset = preset"
              />
              <p
                v-if="!available.length && !showExtra && state.query?.trim()"
                class="p-3 text-xs text-muted"
              >
                {{ tt('No available providers match.') }}
              </p>
              <slot
                v-if="showExtra"
                name="extra"
                :close="cancel"
              />
            </div>
            <SettingsProviderEntry
              footer
              icon="plus"
              :name="tt('Custom provider')"
              @click="state.custom = true"
            />
          </template>
        </template>
      </div>
    </UiModal>
    <div class="set-list">
      <slot name="before" />
      <div
        v-for="{ provider, preset } in entries"
        :key="provider.id"
      >
        <SettingsProviderTile
          :name="provider.name"
          :logo="preset?.icon"
          :dim="!provider.enabled"
          :status="!provider.enabled ? tt('Disabled') : !provider.editable ? tt('Managed') : undefined"
          @click="state.expanded = provider.id"
        >
          {{ provider.scope === 'global' ? tt('Everyone') : tt('Only you') }}
          <slot
            :id="provider.id"
            name="count"
          />
          <template v-if="group === 'llm' || provider.type === 'decision-model'">
            · {{ provider.models.length === 1 ? tt('1 model') : tt('{0} models', [provider.models.length]) }}
          </template>
        </SettingsProviderTile>
        <UiModal
          v-if="state.expanded === provider.id"
          open
          appear
          :label="provider.name"
          data-settings-controls
          class="max-h-full w-[min(610px,100%)] overflow-hidden bg-default"
          @dismiss="state = {}"
        >
          <div
            v-if="group === 'search'"
            class="flex shrink-0 items-center gap-3 border-b border-line px-5 py-3"
          >
            <UiMonogram
              :text="preset?.icon"
              icon="box"
            />
            <div class="min-w-0 flex-1">
              <h2 class="truncate text-sm font-semibold text-strong">
                {{ provider.name }}
              </h2>
              <p class="set-desc">
                {{ provider.scope === 'global' ? tt('Everyone') : tt('Only you') }}
              </p>
            </div>
            <UiIconButton
              icon="close"
              kbd="esc"
              :label="tt('Close')"
              @click="state = {}"
            />
          </div>
          <div class="flex min-h-0 flex-1 flex-col overflow-y-auto">
            <p
              v-if="error"
              role="alert"
              class="px-5 py-2 text-xs text-bad"
            >
              {{ error }}
            </p>
            <slot
              name="card"
              :close="() => { state = {} }"
              :provider="provider"
              :preset="preset"
              :fresh="state.fresh === provider.id"
            />
          </div>
        </UiModal>
      </div>
      <p
        v-if="!entries.length && !$slots.before && !$slots.rows"
        class="set-tile m-0 p-5 text-center text-[12.5px] text-muted"
      >
        {{ tt('No providers connected.') }}
      </p>
      <slot name="rows" />
    </div>
  </section>
</template>
