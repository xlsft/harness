<script setup lang="ts">
import type { GetChatGptSubscriptionResponse, SubscriptionProvider } from '~/gen/harness/agent/v1/localmodels_pb'
import { useSubscriptionStore } from '~/stores/subscription.store'
import { useConnectionStore } from '~/stores/connection.store'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'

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
  pending?: 'read' | 'connect' | 'disconnect'
  unconfirmed?: boolean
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
    void methods.perform('read')
  },
  select() {
    if (!state.value.status || state.value.pending === 'connect') return methods.perform('read')
    return methods.perform(state.value.status.connected ? 'disconnect' : 'connect')
  },
  async list() {
    listing?.abort()
    listing = new AbortController()
    const { signal } = listing
    state.value.listing = true
    await catalog.run(async () => {
      const result = await subscription.list(signal)
      if (!signal.aborted) state.value.providers = result.providers
    })
    if (!signal.aborted) state.value.listing = undefined
  },
  async perform(action: 'read' | 'connect' | 'disconnect') {
    active?.abort()
    active = new AbortController()
    const { signal } = active
    state.value.pending = action
    state.value.authorization = undefined
    state.value.unconfirmed = undefined
    if (action === 'read') state.value.status = undefined
    await run(async () => {
      if (action === 'connect') {
        await subscription.connect(signal, (url) => {
          if (!signal.aborted) state.value.authorization = url
        })
      }
      if (action === 'disconnect') {
        const result = await subscription.disconnect(signal)
        if (!signal.aborted) state.value.unconfirmed = result.revocationUnconfirmed || undefined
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

const canConnect = computed<boolean>(() => !!state.value.status && !state.value.status.connected && !state.value.status.disabled && !state.value.pending)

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
  <section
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
      <div v-show="methods.matches(tt('ChatGPT'))">
        <SettingsProviderEntry
          :name="tt('ChatGPT')"
          logo="openai"
          :title="canConnect ? tt('Use your own ChatGPT plan on this device.') : undefined"
          :aria-label="canConnect ? tt('Continue with ChatGPT') : undefined"
          :disabled="state.pending === 'read' || state.pending === 'disconnect' || (state.status?.disabled && !state.status.connected)"
          @click="methods.select"
        >
          <template #description>
            <template v-if="state.pending === 'connect'">
              {{ tt('Finish signing in on this device in your browser.') }}
            </template>
            <template v-else-if="state.status?.disabled">
              {{ tt('Subscriptions are unavailable for this device or account.') }}
            </template>
            <template v-else-if="state.status?.connected">
              {{ tt('Connected · Only you on this device') }}
            </template>
          </template>
          <SettingsLoader
            v-if="state.pending === 'read'"
            inline
          />
          <span v-else-if="state.pending === 'connect'">{{ tt('Cancel') }}</span>
          <span v-else-if="!state.status">{{ tt('Retry') }}</span>
          <span v-else-if="state.status.connected">{{ state.pending ? tt('Disconnecting…') : tt('Disconnect') }}</span>
        </SettingsProviderEntry>
        <AppExternalLink
          v-if="state.authorization"
          :href="state.authorization"
        >
          {{ tt('Open sign-in page') }}
        </AppExternalLink>
        <AppExternalLink
          v-if="state.status?.connected"
          href="https://chatgpt.com/settings/usage"
        >
          {{ tt('Manage usage') }}
        </AppExternalLink>
        <p
          v-if="state.unconfirmed"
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
      <SettingsModelsPlan
        v-for="plan in state.providers"
        v-show="methods.matches(plan.name)"
        :key="plan.id"
        :plan="plan"
        @changed="methods.list"
        @edit="emit('edit', plan)"
      />
      <SettingsProviderEntry
        v-if="methods.matches(tt('GitHub Copilot'))"
        :name="tt('GitHub Copilot')"
        logo="githubcopilot"
        :aria-label="tt('GitHub Copilot') + ' · ' + tt('Set up in ACP')"
        :title="tt('Runs as a separate agent through Copilot CLI.')"
        @click="emit('copilot')"
      />
      <p
        v-if="state.providers && !methods.matches(tt('ChatGPT')) && !methods.matches(tt('GitHub Copilot')) && !state.providers.some(plan => methods.matches(plan.name))"
        class="p-3"
      >
        {{ tt('No available providers match.') }}
      </p>
    </div>
  </section>
</template>
