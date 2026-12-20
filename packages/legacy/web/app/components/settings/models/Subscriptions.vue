<script setup lang="ts">
import type { PresetView, ProviderView } from '~/lib/providers/types'
import type { GetChatGptSubscriptionResponse, SubscriptionProvider } from '~/gen/harness/agent/v1/localmodels_pb'
import { useSubscriptionStore } from '~/stores/subscription.store'
import { useConnectionStore } from '~/stores/connection.store'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'

const props = defineProps<{ variant?: 'connected', empty?: boolean, serverOnly?: boolean, presets?: PresetView[], providers?: ProviderView[] }>()
const emit = defineEmits<{ copilot: [], edit: [plan: SubscriptionProvider] }>()
const subscription = useSubscriptionStore()
const connection = useConnectionStore()
const { run, error } = useSettingsAction()
const catalog = useSettingsAction()
const state = ref<{
  query?: string
  listing?: boolean
  providers?: SubscriptionProvider[]
  status?: GetChatGptSubscriptionResponse
  pending?: 'read' | 'connect'
  authorization?: string
}>({})
let active: AbortController | undefined
let listing: AbortController | undefined

const methods = {
  matches(name: string) {
    return name.toLowerCase().includes(state.value.query?.trim().toLowerCase() ?? '')
  },
  refresh() {
    void methods.list()
    if (!props.serverOnly) void methods.perform('read')
  },
  select() {
    if (!state.value.status || state.value.pending === 'connect') return methods.perform('read')
    return methods.perform('connect')
  },
  async list() {
    listing?.abort()
    listing = new AbortController()
    const { signal } = listing
    state.value.listing = true
    await catalog.run(async () => {
      if (props.serverOnly) {
        const result = await subscription.serverPlans(props.presets ?? [], signal)
        if (signal.aborted) return
        state.value.providers = result.providers
        return
      }
      const result = await subscription.list(signal)
      if (!signal.aborted) state.value.providers = result.providers
    })
    if (!signal.aborted) state.value.listing = undefined
  },
  async perform(action: 'read' | 'connect') {
    active?.abort()
    active = new AbortController()
    const { signal } = active
    state.value.pending = action
    state.value.authorization = undefined
    if (action === 'read') state.value.status = undefined
    await run(async () => {
      if (props.serverOnly) return
      if (action === 'connect') {
        await subscription.connect(signal, (url) => {
          if (!signal.aborted) state.value.authorization = url
        })
      }
      if (signal.aborted) return
      const status = await subscription.read(signal)
      if (signal.aborted) return
      state.value.status = status
    })
    if (!signal.aborted) {
      state.value.pending = undefined
      state.value.authorization = undefined
    }
  }
}

const showChat = computed(() => !props.serverOnly)
const canConnect = computed<boolean>(() => !!state.value.status && !state.value.status.connected && !state.value.status.disabled && !state.value.pending)

watch(() => subscription.revision, () => {
  if (props.variant === 'connected') methods.refresh()
})
watch(() => connection.version, () => {
  state.value = {}
  methods.refresh()
}, { immediate: true, flush: 'sync' })
onScopeDispose(() => {
  active?.abort()
  listing?.abort()
})
</script>

<template>
  <template v-if="variant === 'connected'">
    <SettingsModelsSubscription
      v-if="state.status?.connected"
      variant="connected"
    />
    <template
      v-for="plan in state.providers"
      :key="plan.id"
    >
      <SettingsModelsSubscription
        v-if="plan.connected"
        variant="connected"
        :plan="plan"
      />
    </template>
    <p
      v-if="subscription.unconfirmed"
      role="alert"
      class="p-2 text-xs text-warn"
    >
      {{ tt('Disconnected locally. Check ChatGPT settings to revoke access.') }}
    </p>
    <p
      v-if="catalog.error.value || error"
      role="alert"
      class="flex items-center gap-2 p-2 text-xs text-bad"
    >
      {{ tt('Could not load subscriptions.') }}
      <UiButton
        :disabled="state.listing || !!state.pending"
        @click="methods.refresh"
      >
        {{ tt('Retry') }}
      </UiButton>
    </p>
    <SettingsLoader
      v-else-if="empty && (state.listing || state.pending)"
      inline
    />
    <p
      v-else-if="empty && !state.status?.connected && !state.providers?.some(plan => plan.connected)"
      class="set-tile m-0 p-5 text-center text-xs text-muted"
    >
      {{ tt('No providers connected.') }}
    </p>
  </template>
  <section
    v-else
    class="flex min-h-0 flex-1 flex-col"
    :aria-label="tt('Subscriptions')"
  >
    <SettingsProviderFilter
      v-model="state.query"
      refreshable
      :refreshing="!!state.pending || !!state.listing"
      @refresh="methods.refresh"
    />
    <div class="min-h-0 flex-1 overflow-y-auto px-3 pb-2 text-xs text-muted">
      <div
        v-if="showChat"
        v-show="methods.matches(tt('ChatGPT'))"
      >
        <SettingsModelsSubscription
          v-if="state.status?.connected"
          @removed="methods.perform('read')"
        />
        <SettingsProviderEntry
          v-else
          :name="tt('ChatGPT')"
          logo="openai"
          :title="canConnect && !serverOnly ? tt('Use your own ChatGPT plan on this device.') : undefined"
          :aria-label="canConnect ? tt('Continue with ChatGPT') : undefined"
          :disabled="state.pending === 'read' || state.status?.disabled"
          @click="methods.select"
        >
          <template #description>
            <template v-if="state.pending === 'connect'">
              {{ tt('Finish signing in on this device in your browser.') }}
            </template>
            <template v-else-if="state.status?.disabled">
              {{ tt('Subscriptions are unavailable for this device or account.') }}
            </template>
          </template>
          <SettingsLoader
            v-if="state.pending === 'read'"
            inline
          />
          <span v-else-if="state.pending === 'connect'">{{ tt('Cancel') }}</span>
          <span v-else-if="!state.status">{{ tt('Retry') }}</span>
        </SettingsProviderEntry>
        <AppExternalLink
          v-if="state.authorization"
          :href="state.authorization"
        >
          {{ tt('Open sign-in page') }}
        </AppExternalLink>
        <p
          v-if="subscription.unconfirmed"
          role="alert"
        >
          {{ tt('Disconnected locally. Check ChatGPT settings to revoke access.') }}
        </p>
        <p
          v-if="error && !state.pending"
          role="alert"
          class="text-bad"
        >
          {{ tt('Could not update the ChatGPT connection. Check your plan permissions and try again.') }}
        </p>
      </div>
      <p
        v-if="catalog.error.value"
        role="alert"
        class="p-2 text-bad"
      >
        {{ tt('Could not load subscriptions.') }}
      </p>
      <SettingsLoader
        v-else-if="!state.providers"
        inline
      />
      <div
        v-for="plan in state.providers"
        v-show="methods.matches(plan.name)"
        :key="plan.id"
      >
        <SettingsModelsSubscription
          v-if="plan.connected"
          :plan="plan"
          @removed="methods.list"
        />
        <SettingsModelsPlan
          v-else
          :plan="plan"
          :server-only="serverOnly"
          @changed="methods.list"
          @edit="emit('edit', plan)"
        />
      </div>
      <SettingsProviderEntry
        v-if="!serverOnly && methods.matches(tt('GitHub Copilot'))"
        :name="tt('GitHub Copilot')"
        logo="githubcopilot"
        :aria-label="tt('GitHub Copilot') + ' · ' + tt('Set up in ACP')"
        :title="tt('Runs as a separate agent through Copilot CLI.')"
        @click="emit('copilot')"
      />
      <p
        v-if="state.providers && !(showChat && methods.matches(tt('ChatGPT'))) && (serverOnly || !methods.matches(tt('GitHub Copilot'))) && !state.providers.some(plan => methods.matches(plan.name))"
        class="p-3"
      >
        {{ tt('No available providers match.') }}
      </p>
    </div>
  </section>
</template>
