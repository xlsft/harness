<script setup lang="ts">
import { PLAN_LOGOS } from '~/lib/providers/subscriptions'
import type { SubscriptionProvider } from '~/gen/harness/agent/v1/localmodels_pb'
import { useSubscriptionStore } from '~/stores/subscription.store'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'

const props = defineProps<{ plan: SubscriptionProvider }>()
const emit = defineEmits<{ changed: [], edit: [] }>()
const subscription = useSubscriptionStore()
const { run, error } = useSettingsAction()
const state = ref<{ pending?: boolean, authorization?: string }>({})
let active: AbortController | undefined

const methods = {
  select() {
    if (!props.plan.connected && state.value.pending) return methods.cancel()
    if (props.plan.connected || props.plan.oauth) return methods.submit()
    emit('edit')
  },
  cancel() {
    active?.abort()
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
      await subscription.add({ providerId: props.plan.id }, signal, (url) => {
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
        <template v-if="state.pending && plan.oauth && !plan.connected">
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
      <span v-else-if="state.pending">
        {{ tt('Cancel') }}
      </span>
    </SettingsProviderEntry>
    <AppExternalLink
      v-if="state.authorization"
      :href="state.authorization"
    >
      {{ tt('Open sign-in page') }}
    </AppExternalLink>
    <SettingsProviderEntry
      v-if="plan.oauth && !plan.disabled && !plan.connected && (state.pending || error)"
      :name="tt('Use a token instead')"
      :logo="PLAN_LOGOS[plan.id]"
      @click="methods.cancel(); emit('edit')"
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
