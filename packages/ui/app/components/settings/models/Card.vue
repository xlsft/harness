<script setup lang="ts">
import { useTemplateRef } from 'vue'
import type Balance from './Balance.vue'
import type Credentials from './Credentials.vue'
import type Discovery from './Discovery.vue'
import { useProviderCard } from '~/composables/settings/useProviderCard'
import type { PresetView, ProtocolView, ProviderView } from '~/lib/providers/types'

const props = defineProps<{
  provider: ProviderView
  preset?: PresetView
  protocols: ProtocolView[]
  canManageGlobal: boolean
  // Open the model list right away (just connected).
  autoOpen?: boolean
}>()
const emit = defineEmits<{ changed: [], error: [message: string] }>()

const balance = useTemplateRef<InstanceType<typeof Balance>>('balance')
const credentials = useTemplateRef<InstanceType<typeof Credentials>>('credentials')
const discovery = useTemplateRef<InstanceType<typeof Discovery>>('discovery')
const connection = useConnectionStore()
const { provider: p, actions, busy, mutate, editing, save, commit } = useProviderCard(props, emit, () => discovery.value?.refresh())
const classifier = computed<boolean>(() => p.value.group === 'classifier')
const needsKey = computed<boolean>(() => !!props.preset?.fields.some(field =>
  field.name === 'api_key' && field.required && (!field.modes?.length || field.modes.includes(p.value.options?.credential_mode ?? ''))
))
// Decision models of a classifier provider (the preset's list; a custom one is set in the classifier).
const decisionModels = computed(() => props.preset?.defaultModels ?? [])

const meta = computed(() => {
  const parts: string[] = []
  if (!props.preset) parts.push(props.protocols.find(x => x.id === p.value.type)?.label ?? p.value.type)
  if (!props.preset || props.preset.local) parts.push(p.value.baseUrl)
  parts.push(p.value.keySet ? `key ${p.value.keyHint}` : 'no key')
  if (p.value.headerNames.length) parts.push(`${p.value.headerNames.length} header${p.value.headerNames.length > 1 ? 's' : ''}`)
  return parts.join(' · ')
})
</script>

<template>
  <div
    class="flex flex-col border-t border-default"
    :aria-label="`${p.name} (${p.scope === 'global' ? 'everyone' : 'yours'})`"
    role="group"
  >
    <SettingsModelsCustom
      v-if="editing"
      :group="p.group"
      :protocols="protocols.filter(x => x.group === p.group)"
      :can-manage-global="canManageGlobal"
      :busy="busy.has('save')"
      :provider="p"
      @update="save"
      @cancel="editing = false"
    />

    <template v-else>
      <SettingsProviderHeader
        :provider="p"
        :preset="preset"
        :meta="meta"
        :needs-key="needsKey"
        :actions="actions"
      >
        <UiButton
          v-if="!classifier"
          size="sm"
          :aria-expanded="!!discovery?.open"
          @click="discovery?.toggle()"
        >
          {{ tt('Models{0}', [p.models.length ? ` · ${p.models.length}` : '']) }}
        </UiButton>
        <UiButton
          v-if="balance?.available"
          :disabled="balance.pending"
          size="sm"
          :aria-expanded="balance.editing"
          @click="balance?.toggle()"
        >
          {{ balance.label }}
        </UiButton>
        <UiButton
          v-if="!preset?.cloud"
          size="sm"
          :disabled="credentials?.pending"
          :aria-expanded="credentials?.mode === 'add'"
          @click="credentials?.edit({ kind: 'add' })"
        >
          {{ tt('Add key') }}
        </UiButton>
        <UiButton
          v-if="preset"
          size="sm"
          :disabled="credentials?.pending"
          :aria-expanded="credentials?.mode === 'primary'"
          @click="credentials?.edit({ kind: 'primary' })"
        >
          {{ p.keySet ? tt('Replace key') : tt('Set key') }}
        </UiButton>
        <UiButton
          v-else
          size="sm"
          @click="editing = true"
        >
          {{ tt('Edit') }}
        </UiButton>
      </SettingsProviderHeader>

      <SettingsModelsCredentials
        ref="credentials"
        :provider="p"
        :preset="preset"
        :commit="commit"
      />
    </template>

    <SettingsModelsBalance
      v-if="p.editable && p.group === 'llm'"
      :key="`${connection.version}:${p.id}`"
      ref="balance"
      :provider="p"
      :hidden="editing"
      @error="emit('error', $event)"
    />

    <SettingsModelsEnabled
      v-if="!classifier && p.models.length"
      :provider="p"
      :visible="!editing && !discovery?.open"
      :busy="busy"
      :mutate="mutate"
    />

    <template v-if="!editing">
      <SettingsProviderChoice
        v-if="classifier"
        :provider="p"
      />

      <!-- Classifier: its decision models -->
      <div
        v-if="classifier && decisionModels.length"
        class="flex flex-wrap items-center gap-1.5 pr-3 pb-2.5 pl-[52px] text-[11.5px] text-muted max-sm:pl-3"
      >
        {{ tt('Decision model{0}:', [decisionModels.length > 1 ? 's' : '']) }}
        <span
          v-for="m in decisionModels"
          :key="m.upstream"
          class="border border-default px-1.5 font-mono text-[11px] text-toned"
        >{{ m.upstream }}</span>
      </div>
    </template>

    <SettingsModelsDiscovery
      v-if="!classifier"
      ref="discovery"
      :provider="p"
      :preset="preset"
      :auto-open="autoOpen"
      :hidden="editing"
      :busy="busy"
      :mutate="mutate"
      @changed="emit('changed')"
      @error="emit('error', $event)"
    />
  </div>
</template>
