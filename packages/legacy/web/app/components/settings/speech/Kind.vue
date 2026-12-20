<script setup lang="ts">
import { useSpeechChoices } from '~/composables/settings/useSpeechChoices'
import { useSpeechProviders } from '~/composables/settings/useSpeechProviders'
import type { LocalSpeechModelView, SpeechKindName, SpeechProviderView, SpeechSettings, SpeechSettingsPatch } from '~/lib/speech/types'

const props = defineProps<{
  serverOnly?: boolean
  kind: SpeechKindName
  providers: SpeechProviderView[]
  settings: SpeechSettings
  models: LocalSpeechModelView[]
  canManageGlobal: boolean
}>()
const emit = defineEmits<{ update: [patch: SpeechSettingsPatch], reload: [], error: [message: string] }>()

const autoRead = useAutoReadAloud()
const { groups, providerRows, draft, keys, models: modelActions } = useSpeechProviders(props, (event: 'reload' | 'error', message?: string) => {
  if (event === 'reload') return emit('reload')
  failure.value = message ?? ''
  emit('error', failure.value)
})
const { stt, provider, fields, select, preview, previewing, previewBlocked } = useSpeechChoices(props, groups, emit)

const picking = ref(false)
const selected = ref<string>()
const current = computed(() => providerRows.value.find(row => row.provider.id === selected.value))
const connected = computed(() => providerRows.value.filter(row => row.provider.id === 'macos-say' || row.provider.keySet || row.provider.available || row.models.some(m => m.model.installed || m.percent !== undefined)))
const available = computed(() => {
  const ids = new Set(connected.value.map(row => row.provider.id))
  return {
    local: groups.value.local.filter(item => !ids.has(item.id)),
    global: groups.value.global.filter(item => !ids.has(item.id) && props.canManageGlobal)
  }
})
const failure = ref('')
function close() {
  picking.value = false
  selected.value = undefined
  keys.edit()
  failure.value = ''
}
function choose(provider: SpeechProviderView) {
  selected.value = provider.id
  if (provider.location === 'global' && !provider.keySet && props.canManageGlobal) keys.edit(provider.id)
}
async function saveKey() {
  await keys.save()
  if (!draft.value) close()
}
const mb = (n: number) => n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`
</script>

<template>
  <UiSettingsSection
    class="mb-8"
    :title="stt ? tt('Speech to text') : tt('Text to speech')"
    :description="stt ? tt('Dictate a message and review the text before sending it.') : tt('Listen to replies using the speaker button under a message.')"
  >
    <section class="mt-2 mb-6 flex flex-col gap-3">
      <div class="flex items-center justify-between gap-3">
        <div>
          <h3 class="text-[13px] font-semibold text-strong">
            {{ tt('Providers') }}
          </h3>
          <p
            v-if="!serverOnly"
            class="set-desc mt-1"
          >
            {{ stt ? tt('Connect a dictation service or download a model for offline use.') : tt('Choose a voice service or use voices installed on this device.') }}
          </p>
        </div>
        <SettingsAddButton
          v-if="available.local.length || available.global.length"
          :label="tt('Add provider')"
          @click="picking = true"
        />
      </div>
      <div class="set-list">
        <SettingsProviderTile
          v-for="{ provider: item } in connected"
          :key="item.id"
          :status="provider?.id === item.id ? tt('In use') : undefined"
          :icon="stt ? 'mic' : 'speaker'"
          :logo="item.icon"
          :name="item.name"
          @click="choose(item)"
        >
          {{ item.id === 'macos-say' ? tt('Built in · This device') : item.location === 'local' ? tt('This device') : tt('All devices') }}
        </SettingsProviderTile>
        <p
          v-if="!connected.length"
          class="set-tile m-0 p-5 text-center text-[12.5px] text-muted"
        >
          {{ tt('No providers connected.') }}
        </p>
      </div>
    </section>
    <div>
      <h3 class="text-[13px] font-semibold text-strong">
        {{ tt('Defaults') }}
      </h3>
      <p
        v-if="!serverOnly"
        class="set-sub"
      >
        {{ stt ? tt('Choose how to transcribe your messages across devices.') : tt('Choose how replies sound across devices.') }}
      </p>
      <UiSettingsSelect
        v-for="field in fields"
        :key="field.key"
        wide
        :label="field.label"
        :description="field.description"
        :model-value="field.value"
        :options="field.options"
        :disabled="field.disabled"
        :select-label="field.ariaLabel"
        @update:model-value="select(field.key, $event)"
      >
        <template
          v-if="field.key === 'speed' && provider"
          #actions
        >
          <UiButton
            size="md"
            :disabled="!provider.available || previewBlocked"
            @click="preview"
          >
            <UiIcon
              :name="previewing ? 'stop' : 'speaker'"
              :size="13"
            />{{ previewing ? tt('Stop') : tt('Preview') }}
          </UiButton>
        </template>
      </UiSettingsSelect>

      <UiSettingsToggle
        v-if="!stt"
        v-model="autoRead"
        :label="tt('Read answers automatically')"
        :description="tt('Each new answer is read aloud when it finishes. This device only.')"
      />
    </div>

    <SettingsAddDialog
      v-if="picking || current"
      :title="current?.provider.name ?? tt('Add provider')"
      :error="failure"
      :back="!!current && picking"
      @close="close"
      @back="close(); picking = true"
    >
      <template v-if="!current">
        <div
          v-for="(items, location) in available"
          :key="location"
          class="mb-4 last:mb-0"
        >
          <h3
            v-if="items.length"
            class="mb-1 px-2 text-[12px] font-medium text-muted"
          >
            {{ location === 'local' ? tt('This device') : tt('All devices') }}
          </h3>
          <SettingsProviderEntry
            v-for="item in items"
            :key="item.id"
            :icon="stt ? 'mic' : 'speaker'"
            :logo="item.icon"
            :name="item.name"
            @click="choose(item)"
          />
        </div>
      </template>
      <div
        v-for="{ provider: p, models: localModels, canManage, editing, saving, status, reason } in current ? [current] : []"
        :key="p.id"
        class="flex flex-col gap-3"
      >
        <div class="flex items-center gap-3">
          <div class="min-w-0 flex-1 text-[12px] text-muted">
            <p>{{ p.description }}</p>
            <p v-if="reason">
              {{ reason }}
            </p>
            <p v-else-if="!editing">
              {{ status }}
            </p>
          </div>
          <AppExternalLink
            v-if="p.docsUrl"
            :href="p.docsUrl"
            class="max-sm:hidden"
          >
            {{ tt('Docs') }}
          </AppExternalLink>
          <template v-if="canManage">
            <SettingsProviderRemove
              v-if="p.keySet"
              :disabled="saving"
              :target="p.name"
              :action="tt('Remove key')"
              :warning="tt('This key will stop working for everyone on this server.')"
              :remove="() => keys.clear(p.id)"
            />
            <UiButton
              v-else-if="!editing"
              size="md"
              @click="keys.edit(p.id)"
            >
              {{ tt('Set key') }}
            </UiButton>
          </template>
        </div>

        <label
          v-if="p.available && p.location === 'local'"
          class="set-row text-xs text-strong"
        >
          {{ tt('Use on this device') }}
          <UiToggle
            :label="tt('Use {0} on this device', [p.name])"
            :model-value="settings.device[kind].providerId === p.id"
            @update:model-value="select('device', $event ? p.id : '')"
          />
        </label>
        <template v-if="p.id === 'macos-say' && provider?.id === p.id">
          <UiSettingsSelect
            v-for="field in fields.filter(item => item.key === 'voice' || item.key === 'speed')"
            :key="field.key"
            :label="field.label"
            :model-value="field.value"
            :options="field.options"
            :disabled="field.disabled"
            @update:model-value="select(field.key, $event)"
          />
          <UiButton
            size="md"
            class="self-end"
            :disabled="previewBlocked"
            @click="preview"
          >
            <UiIcon
              :name="previewing ? 'stop' : 'speaker'"
              :size="14"
            />
            {{ previewing ? tt('Stop') : tt('Preview') }}
          </UiButton>
        </template>
        <SettingsProviderForm
          v-if="editing && draft"
          :shared="false"
          :can-share="false"
          :busy="saving"
          :ready="!!draft.apiKey.trim()"
          :action="tt('Save')"
          @submit="saveKey"
          @cancel="close"
        >
          <UiField
            v-model="draft.apiKey"
            type="password"
            autocomplete="off"
            :label="tt('New API key for {0}', [p.name])"
            :placeholder="tt('New API key')"
            :disabled="saving"
          />
        </SettingsProviderForm>
        <p
          v-if="p.location === 'global' && p.keySet && p.keyHint"
          class="m-0  text-[11.5px] text-muted"
        >
          {{ tt('Key {0}', [p.keyHint]) }}
        </p>

        <ul
          v-if="localModels.length"
          class="set-list m-0 list-none p-0"
        >
          <li
            v-for="{ model: m, busy, percent } in localModels"
            :key="m.id"
            class="set-tile flex items-center gap-3 p-3 text-[12px]"
          >
            <span class="flex min-w-0 flex-1 flex-col gap-0.5">
              <span class="flex items-center gap-2 text-strong">
                {{ m.name }}
                <span
                  v-if="m.recommended"
                  class="text-xs font-medium text-strong"
                >{{ tt('recommended') }}</span>
              </span>
              <span class="text-[11.5px] text-muted">{{ [mb(m.sizeBytes), m.languages.slice(0, 4).join(', '), m.description].filter(Boolean).join(' · ') }}</span>
            </span>
            <span
              v-if="percent !== undefined"
              class="flex w-[110px] shrink-0 items-center gap-2 text-[11px] text-muted tabular-nums"
            >
              <span class="h-1 flex-1 bg-raised">
                <span
                  class="block h-full bg-accent"
                  :style="{ width: `${percent}%` }"
                />
              </span>{{ percent }}%
            </span>
            <SettingsProviderRemove
              v-else-if="m.installed"
              :disabled="busy"
              :target="m.name"
              :action="tt('Delete')"
              :warning="tt('This removes the model from this device.')"
              :remove="() => modelActions.remove(m.id)"
            />
            <UiButton
              v-else
              size="md"
              :disabled="m.unsupported || busy"
              :title="m.unsupported ? tt('Not available for this computer') : undefined"
              @click="modelActions.download(m.id)"
            >
              {{ tt('Download') }}
            </UiButton>
          </li>
        </ul>
      </div>
    </SettingsAddDialog>
  </UiSettingsSection>
</template>
