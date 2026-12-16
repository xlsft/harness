<script setup lang="ts">
import { useTemplateRef } from 'vue'
import type Balance from './Balance.vue'
import type Credentials from './Credentials.vue'
import { useProviderModels } from '~/composables/settings/useProviderModels'
import type { PresetView, ProtocolView, ProviderView } from '~/lib/providers/types'
import { contextLabel } from '~/lib/providers/types'

const props = defineProps<{
  provider: ProviderView
  preset?: PresetView
  protocols: ProtocolView[]
  canManageGlobal: boolean
  // Open the model list right away (just connected).
  autoOpen?: boolean
}>()
const emit = defineEmits<{ changed: [], error: [message: string] }>()

const connection = useConnectionStore()
const {
  card, classifier,
  open, openModels, discovering, candidates, filter, manual, shown, enabledIds, setModel, addManual
} = useProviderModels(props, emit)
const { provider: p, actions, busy, mutate, editing, save, commit } = card
const needsKey = computed<boolean>(() => !!props.preset?.fields.some(field =>
  field.name === 'api_key' && field.required && (!field.modes?.length || field.modes.includes(p.value.options?.credential_mode ?? ''))
))
// Decision models of a classifier provider (the preset's list; a custom one is set in the classifier).
const decisionModels = computed(() => props.preset?.defaultModels ?? [])

// --- Edit / key / disconnect -----------------------------------------------------------------------

const balance = useTemplateRef<InstanceType<typeof Balance>>('balance')
const credentials = useTemplateRef<InstanceType<typeof Credentials>>('credentials')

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
          :aria-expanded="open"
          @click="openModels"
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
      :visible="!editing && !open"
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

      <!-- Discovery and manual model entry -->
      <div
        v-if="!classifier && open"
        class="flex flex-col pr-3 pb-2.5 pl-[52px] max-sm:pl-3"
      >
        <div class="flex flex-col gap-1.5 border border-default p-2">
          <div class="flex items-center gap-2 text-[11.5px] text-muted">
            <span v-if="discovering">{{ tt('Asking the service for its models…') }}</span>
            <span v-else-if="candidates">{{ tt('{0} {1} · {2} on', [candidates.length, preset && !preset.discoversModels ? 'models in the preset' : 'models offered', p.models.length]) }}</span>
            <span class="flex-1" />
            <UiInput
              v-if="(candidates?.length ?? 0) > 10"
              v-model="filter"
              :aria-label="tt('Filter models')"
              :placeholder="tt('Filter')"
              class="w-full bg-default max-w-[200px]"
            />
          </div>
          <div class="max-h-[260px] overflow-y-auto">
            <label
              v-for="model in shown"
              :key="'id' in model ? `saved:${model.id}` : `offered:${model.upstream}`"
              class="flex cursor-pointer items-center gap-2 py-[3px] text-[11.5px] hover:bg-hover"
            >
              <UiToggle
                :model-value="enabledIds.has(model.upstream)"
                :disabled="busy.has(`m:${model.upstream}`)"
                :label="tt('Use {0}', [model.upstream])"
                @update:model-value="setModel(model, $event)"
              />
              <span class="truncate text-toned">{{ model.name || model.upstream }}</span>
              <span
                v-if="'id' in model || (model.name && model.name !== model.upstream)"
                class="truncate font-mono text-[11px] text-dimmed"
              >{{ model.upstream }}</span>
              <span
                v-if="'modelIds' in model"
                class="ml-auto text-dimmed"
              >{{ contextLabel(model.contextWindow) }}</span>
            </label>
          </div>
          <form
            class="flex gap-2"
            @submit.prevent="addManual"
          >
            <UiInput
              v-model="manual"
              :aria-label="tt('Model id for {0}', [p.name])"
              :placeholder="tt('Another model by its id')"
              class="w-full bg-default"
            />
            <UiButton
              size="sm"
              type="submit"
              :disabled="!manual.trim() || busy.has(`m:${manual.trim()}`)"
            >
              {{ tt('Add') }}
            </UiButton>
          </form>
        </div>
      </div>
    </template>
  </div>
</template>
