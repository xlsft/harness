<script setup lang="ts">
import type { MessageInitShape } from '@bufbuild/protobuf'
import type { ConnectSubscriptionRequestSchema, SubscriptionProvider } from '~/gen/harness/agent/v1/localmodels_pb'
import type { PresetView, ProviderDraft, ProviderView } from '~/lib/providers/types'
import { useConnectionStore } from '~/stores/connection.store'
import { useSubscriptionStore } from '~/stores/subscription.store'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'

const props = defineProps<{
  serverOnly?: boolean
  plan: SubscriptionProvider
  busy: boolean
  canManageGlobal: boolean
  presets: PresetView[]
  providers: ProviderView[]
}>()
const emit = defineEmits<{ create: [draft: ProviderDraft], cancel: [] }>()
const shared = defineModel<boolean>('shared')
const connection = useConnectionStore()
const subscription = useSubscriptionStore()
const { run, error } = useSettingsAction()
const request = ref<MessageInitShape<typeof ConnectSubscriptionRequestSchema>>({ providerId: props.plan.id })
const controller = new AbortController()
const state = ref<{ pending?: boolean }>({})

async function submit() {
  const apiKey = request.value.apiKey?.trim()
  if (!apiKey || props.busy || state.value.pending || props.plan.disabled) return
  if (props.serverOnly && !shared.value && server.value) {
    emit('create', { ...server.value, scope: 'personal', apiKey })
    return
  }
  if (shared.value) {
    if (!canShare.value || !server.value) return
    emit('create', { ...server.value, apiKey })
    return
  }
  state.value.pending = true
  const success = await run(() => subscription.add({ ...request.value, apiKey }, controller.signal))
  if (controller.signal.aborted) return
  state.value.pending = undefined
  if (success) emit('cancel')
}

const server = computed<ProviderDraft | undefined>(() => subscription.resolveServer(props.plan, props.presets))
const canShare = computed<boolean>(() => props.canManageGlobal && !!server.value && !props.providers.some(provider =>
  provider.scope === 'global' && (server.value?.presetId ? provider.presetId === server.value.presetId : provider.baseUrl === server.value?.baseUrl)
))

watch(() => connection.version, () => emit('cancel'), { flush: 'sync' })
onScopeDispose(() => {
  controller.abort()
  request.value.apiKey = undefined
})
</script>

<template>
  <SettingsProviderForm
    :shared="!!shared"
    :can-share="canShare"
    :busy="busy || !!state.pending"
    :ready="!!request.apiKey?.trim() && !plan.disabled && (!shared || canShare)"
    :aria-label="tt('Connect {0}', [plan.name])"
    @update:shared="shared = $event || undefined"
    @submit="submit"
    @cancel="emit('cancel')"
  >
    <SettingsProviderField
      v-model="request.apiKey"
      :field="{ name: 'api_key', label: shared ? tt('API key') : tt('Personal API key'), required: true, placeholder: '' }"
      :key-url="plan.keyUrl"
      autofocus
    />
    <p
      v-if="plan.id === 'minimax-plan'"
      class="set-desc"
    >
      {{ tt('Use your Token Plan key starting with sk-cp.') }}
    </p>
    <p
      v-if="error && !state.pending"
      role="alert"
      class="text-xs text-bad"
    >
      {{ tt('Could not update {0}. Check your access and try again.', [plan.name]) }}
    </p>
  </SettingsProviderForm>
</template>
