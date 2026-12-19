<script setup lang="ts">
import type { MessageInitShape } from '@bufbuild/protobuf'
import type { ConnectSubscriptionRequestSchema, SubscriptionProvider } from '~/gen/harness/agent/v1/localmodels_pb'
import { useSubscriptionStore } from '~/stores/subscription.store'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'

const props = defineProps<{ plan: SubscriptionProvider }>()
const emit = defineEmits<{ changed: [] }>()
const subscription = useSubscriptionStore()
const { run, error } = useSettingsAction()
const request = ref<MessageInitShape<typeof ConnectSubscriptionRequestSchema>>({ providerId: props.plan.id })
const PLAN_LOGOS: Record<string, string> = {
  'kimi-code': 'kimi',
  'kimi-code-global': 'kimi',
  'zai-coding': 'zai',
  'huggingface': 'huggingface',
  'minimax-plan': 'minimax',
  'ollama-cloud': 'ollama'
}
const state = ref<{ editing?: boolean, pending?: boolean, authorization?: string }>({})
let active: AbortController | undefined

const methods = {
  select() {
    if (!props.plan.connected && (state.value.pending || state.value.editing)) return methods.cancel()
    if (props.plan.connected || props.plan.oauth) return methods.submit()
    state.value.editing = true
  },
  cancel() {
    active?.abort()
    request.value.apiKey = undefined
    state.value = {}
    error.value = ''
  },
  async submit() {
    if (state.value.pending) return
    active = new AbortController()
    const { signal } = active
    state.value.pending = true
    const success = await run(async () => {
      if (props.plan.connected) return subscription.remove(props.plan.id, signal)
      await subscription.add({ ...request.value }, signal, (url) => {
        if (!signal.aborted) state.value.authorization = url
      })
    })
    if (signal.aborted) return
    state.value.pending = undefined
    state.value.authorization = undefined
    if (!success) return
    methods.cancel()
    emit('changed')
  }
}

onScopeDispose(methods.cancel)
</script>

<template>
  <div>
    <SettingsProviderEntry
      :name="plan.name"
      :logo="PLAN_LOGOS[plan.id]"
      :disabled="plan.connected ? !!state.pending : plan.disabled"
      @click="methods.select"
    >
      <template #description>
        <template v-if="state.pending && plan.oauth && !state.editing && !plan.connected">
          {{ tt('Finish signing in on this device in your browser.') }}
        </template>
        <template v-else-if="plan.connected">
          {{ plan.id === 'ollama-cloud' ? tt('Key saved. The first chat verifies access.') : tt('Connected · {0} models', [plan.modelCount]) }}
        </template>
        <template v-else-if="plan.disabled">
          {{ tt('Unavailable for this device or account.') }}
        </template>
        <template v-else-if="plan.id === 'huggingface'">
          {{ tt('Usage beyond included credits may cost extra.') }}
        </template>
      </template>
      <span v-if="plan.connected">
        {{ state.pending ? tt('Disconnecting…') : tt('Disconnect') }}
      </span>
      <span v-else-if="state.pending || state.editing">
        {{ tt('Cancel') }}
      </span>
    </SettingsProviderEntry>
    <div
      v-if="state.editing"
      class="space-y-2 p-2"
    >
      <p>{{ plan.id === 'minimax-plan' ? tt('Use your Token Plan key starting with sk-cp.') : tt('Personal key · This device only') }}</p>
      <label class="flex flex-col gap-1">
        {{ tt('Personal API key') }}
        <UiInput
          v-model="request.apiKey"
          type="password"
          autocomplete="off"
          :disabled="!!state.pending"
        />
      </label>
      <div class="flex items-center justify-between gap-2">
        <AppExternalLink :href="plan.keyUrl">
          {{ tt('Get a key') }}
        </AppExternalLink>
        <UiButton
          size="md"
          variant="primary"
          :disabled="!request.apiKey?.trim() || !!state.pending"
          @click="methods.submit"
        >
          {{ state.pending ? tt('Connecting…') : tt('Connect') }}
        </UiButton>
      </div>
    </div>
    <AppExternalLink
      v-else-if="state.authorization"
      :href="state.authorization"
    >
      {{ tt('Open sign-in page') }}
    </AppExternalLink>
    <SettingsProviderEntry
      v-if="plan.oauth && !plan.disabled && !plan.connected && !state.editing && (state.pending || error)"
      :name="tt('Use a token instead')"
      :logo="PLAN_LOGOS[plan.id]"
      @click="methods.cancel(); state.editing = true"
    />
    <p
      v-if="error && !state.pending"
      role="alert"
      class="text-bad"
    >
      {{ tt('Could not update {0}. Check your access and try again.', [plan.name]) }}
    </p>
  </div>
</template>
