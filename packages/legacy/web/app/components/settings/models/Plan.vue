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
const state = ref<{ editing?: boolean, pending?: boolean, authorization?: string }>({})
let active: AbortController | undefined

const methods = {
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
  <div class="space-y-2 border-t border-line pt-3">
    <div class="flex flex-wrap items-center gap-3">
      <UiMonogram :text="plan.name" />
      <div class="min-w-0 flex-1">
        <h4 class="text-sm font-medium text-strong">
          {{ plan.name }}
        </h4>
        <p aria-live="polite">
          <template v-if="plan.disabled">
            {{ tt('Unavailable for this device or account.') }}
          </template>
          <template v-else-if="state.authorization">
            {{ tt('Finish signing in on this device in your browser.') }}
          </template>
          <template v-else-if="state.pending && !plan.connected">
            {{ tt('Connecting…') }}
          </template>
          <template v-else-if="plan.connected && plan.id === 'ollama-cloud'">
            {{ tt('Key saved. The first chat verifies access.') }}
          </template>
          <template v-else-if="plan.connected">
            {{ tt('Connected · {0} models', [plan.modelCount]) }}
          </template>
          <template v-else-if="plan.id === 'huggingface'">
            {{ tt('Usage beyond included credits may cost extra.') }}
          </template>
          <template v-else-if="plan.id === 'minimax-plan'">
            {{ tt('Use your Token Plan key starting with sk-cp.') }}
          </template>
          <template v-else>
            {{ tt('Personal key · This device only') }}
          </template>
        </p>
      </div>
      <UiButton
        v-if="plan.connected"
        size="md"
        :disabled="!!state.pending"
        @click="methods.submit"
      >
        {{ state.pending ? tt('Disconnecting…') : tt('Disconnect') }}
      </UiButton>
      <UiButton
        v-else-if="state.pending || state.editing"
        size="md"
        @click="methods.cancel"
      >
        {{ tt('Cancel') }}
      </UiButton>
      <UiButton
        v-else
        size="md"
        :disabled="plan.disabled"
        @click="plan.oauth ? methods.submit() : state.editing = true"
      >
        {{ tt('Connect') }}
      </UiButton>
    </div>
    <div
      v-if="state.editing"
      class="space-y-2"
    >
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
    <UiButton
      v-else-if="plan.oauth && !plan.disabled && !plan.connected && !state.pending"
      variant="ghost"
      @click="state.editing = true"
    >
      {{ tt('Use a token instead') }}
    </UiButton>
    <p
      v-if="error && !state.pending"
      role="alert"
      class="text-bad"
    >
      {{ tt('Could not update {0}. Check your access and try again.', [plan.name]) }}
    </p>
  </div>
</template>
