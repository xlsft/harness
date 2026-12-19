<script setup lang="ts">
import type { GetChatGptSubscriptionResponse, SubscriptionProvider } from '~/gen/harness/agent/v1/localmodels_pb'
import { useSubscriptionStore } from '~/stores/subscription.store'
import { useConnectionStore } from '~/stores/connection.store'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'

const emit = defineEmits<{ copilot: [] }>()
const subscription = useSubscriptionStore()
const connection = useConnectionStore()
const { run, error } = useSettingsAction()
const catalog = useSettingsAction()
const state = ref<{
  providers?: SubscriptionProvider[]
  status?: GetChatGptSubscriptionResponse
  pending?: 'read' | 'connect' | 'disconnect'
  unconfirmed?: boolean
  authorization?: string
}>({})
let active: AbortController | undefined
let listing: AbortController | undefined

const methods = {
  async list() {
    listing?.abort()
    listing = new AbortController()
    const { signal } = listing
    await catalog.run(async () => {
      const result = await subscription.list(signal)
      if (!signal.aborted) state.value.providers = result.providers
    })
  },
  async perform(action: 'read' | 'connect' | 'disconnect') {
    active?.abort()
    active = new AbortController()
    const { signal } = active
    state.value = { providers: state.value.providers, pending: action, status: action === 'read' ? undefined : state.value.status }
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
watch(() => connection.version, () => {
  state.value = {}
  void methods.list()
  void methods.perform('read')
}, { immediate: true, flush: 'sync' })
onScopeDispose(() => {
  active?.abort()
  listing?.abort()
})
</script>

<template>
  <section
    class="space-y-3 overflow-y-auto px-5 py-4 text-xs text-muted"
    :aria-label="tt('Subscriptions')"
  >
    <div class="flex flex-wrap items-center gap-3">
      <UiMonogram text="OpenAI" />
      <div class="min-w-0 flex-1">
        <h4 class="text-sm font-medium text-strong">
          {{ tt('ChatGPT') }}
        </h4>
        <p aria-live="polite">
          <template v-if="state.pending === 'connect'">
            {{ tt('Finish signing in on this device in your browser.') }}
          </template>
          <template v-else-if="state.status?.disabled">
            {{ tt('Subscriptions are unavailable for this device or account.') }}
          </template>
          <template v-else-if="state.status?.connected">
            {{ tt('Connected · Only you on this device') }}
          </template>
          <template v-else>
            {{ tt('Use your own ChatGPT plan on this device.') }}
          </template>
        </p>
      </div>
      <SettingsLoader
        v-if="state.pending === 'read'"
        inline
      />
      <UiButton
        v-else-if="state.pending === 'connect'"
        size="md"
        @click="methods.perform('read')"
      >
        {{ tt('Cancel') }}
      </UiButton>
      <UiButton
        v-else-if="!state.status"
        size="md"
        @click="methods.perform('read')"
      >
        {{ tt('Retry') }}
      </UiButton>
      <UiButton
        v-else-if="state.status.connected"
        size="md"
        :disabled="!!state.pending"
        @click="methods.perform('disconnect')"
      >
        {{ state.pending ? tt('Disconnecting…') : tt('Disconnect') }}
      </UiButton>
      <UiButton
        v-else
        size="md"
        variant="primary"
        :disabled="state.status.disabled"
        @click="methods.perform('connect')"
      >
        {{ tt('Continue with ChatGPT') }}
      </UiButton>
    </div>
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
    <div
      v-if="catalog.error.value"
      role="alert"
      class="flex items-center justify-between gap-2 text-bad"
    >
      {{ tt('Could not load subscriptions.') }}
      <UiButton @click="methods.list">
        {{ tt('Retry') }}
      </UiButton>
    </div>
    <SettingsModelsPlan
      v-for="plan in state.providers"
      :key="plan.id"
      :plan="plan"
      @changed="methods.list"
    />
    <div class="flex flex-wrap items-center gap-3 border-t border-line pt-3">
      <UiMonogram text="GitHub" />
      <div class="min-w-0 flex-1">
        <h4 class="text-sm font-medium text-strong">
          {{ tt('GitHub Copilot') }}
        </h4>
        <p>{{ tt('Runs as a separate agent through Copilot CLI.') }}</p>
      </div>
      <UiButton
        size="md"
        @click="emit('copilot')"
      >
        {{ tt('Set up in ACP') }}
      </UiButton>
    </div>
  </section>
</template>
