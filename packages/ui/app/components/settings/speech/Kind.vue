<script setup lang="ts">
import { useSpeechChoices } from '~/composables/settings/useSpeechChoices'
import { useSpeechProviders } from '~/composables/settings/useSpeechProviders'
import type { LocalSpeechModelView, SpeechKindName, SpeechProviderView, SpeechSettings, SpeechSettingsPatch } from '~/lib/speech/types'

const props = defineProps<{
  kind: SpeechKindName
  providers: SpeechProviderView[]
  settings: SpeechSettings
  models: LocalSpeechModelView[]
  canManageGlobal: boolean
}>()
const emit = defineEmits<{ update: [patch: SpeechSettingsPatch], reload: [], error: [message: string] }>()

const autoRead = useAutoReadAloud()
const { stt, provider, fields, select, preview, previewing } = useSpeechChoices(props, emit)
const { providerRows, draft, keys, models: modelActions, pending, progress } = useSpeechProviders(props, emit)

const mb = (n: number) => n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`
</script>

<template>
  <UiSettingsSection
    class="mb-8"
    :title="stt ? tt('Speech to text') : tt('Text to speech')"
    :description="stt ? tt('Turns what you say into a message in the composer.') : tt('Reads answers aloud from the speaker button under them.')"
  >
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
          :disabled="!provider.available"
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

    <div class="mt-3 overflow-hidden border border-default">
      <div
        v-for="{ provider: p, models: localModels, canManage, status, reason } in providerRows"
        :key="p.id"
        class="flex flex-col border-t border-default first:border-t-0"
      >
        <div class="flex items-center gap-3 px-3 py-2.5">
          <UiMonogram
            :text="p.icon"
            :dim="!p.available"
          />
          <span class="flex min-w-0 flex-1 flex-col gap-0.5">
            <span class="flex items-center gap-2 text-[12.5px] text-strong">
              {{ p.name }}
              <span class="text-[11px] text-muted">{{ p.location === 'local' ? 'this computer' : 'server' }}</span>
              <span
                class="text-[11px]"
                :class="p.available ? 'text-ok' : 'text-muted'"
              >{{ status }}</span>
            </span>
            <span class="truncate text-[11.5px] text-muted">{{ p.description }}</span>
            <span
              v-if="reason"
              class="text-[11.5px] text-muted"
            >{{ reason }}</span>
          </span>
          <AppExternalLink
            v-if="p.docsUrl"
            :href="p.docsUrl"
            class="max-sm:hidden"
          >
            {{ tt('Docs') }}
          </AppExternalLink>
          <template v-if="canManage">
            <UiButton
              v-if="p.keySet"
              size="sm"
              tone="danger"
              :disabled="pending.keys.has(p.id)"
              @click="keys.clear(p.id)"
            >
              {{ tt('Remove key') }}
            </UiButton>
            <UiButton
              v-else-if="draft?.id !== p.id"
              size="sm"
              @click="keys.edit(p.id)"
            >
              {{ tt('Set key') }}
            </UiButton>
          </template>
        </div>

        <SettingsProviderForm
          v-if="draft && draft.id === p.id && canManage && !p.keySet"
          :shared="false"
          :can-share="false"
          :busy="pending.keys.has(p.id)"
          :ready="!!draft.key.trim()"
          :action="tt('Save')"
          @submit="keys.save"
          @cancel="keys.edit()"
        >
          <UiField
            v-model="draft.key"
            type="password"
            autocomplete="off"
            :label="tt('New API key for {0}', [p.name])"
            :placeholder="tt('New API key')"
            :disabled="pending.keys.has(p.id)"
          />
        </SettingsProviderForm>
        <p
          v-if="p.location === 'global' && p.keySet && p.keyHint"
          class="m-0 px-3 pb-2.5 pl-[52px] text-[11.5px] text-muted"
        >
          {{ tt('Key {0}', [p.keyHint]) }}
        </p>

        <ul
          v-if="localModels.length"
          class="m-0 flex list-none flex-col border-t border-default p-0"
        >
          <li
            v-for="m in localModels"
            :key="m.id"
            class="flex items-center gap-3 py-2 pr-3 pl-[52px] text-[12px]"
          >
            <span class="flex min-w-0 flex-1 flex-col gap-0.5">
              <span class="flex items-center gap-2 text-strong">
                {{ m.name }}
                <span
                  v-if="m.recommended"
                  class="text-[11px] text-accent"
                >{{ tt('recommended') }}</span>
              </span>
              <span class="truncate text-[11.5px] text-muted">{{ [mb(m.sizeBytes), m.languages.slice(0, 4).join(', '), m.description].filter(Boolean).join(' · ') }}</span>
            </span>
            <span
              v-if="progress.has(m.id) || m.downloading"
              class="flex w-[110px] shrink-0 items-center gap-2 text-[11px] text-muted tabular-nums"
            >
              <span class="h-1 flex-1 bg-raised">
                <span
                  class="block h-full bg-accent"
                  :style="{ width: `${progress.get(m.id) ?? 0}%` }"
                />
              </span>{{ progress.get(m.id) ?? 0 }}%
            </span>
            <UiButton
              v-else-if="m.installed"
              size="sm"
              tone="danger"
              :disabled="pending.models.has(m.id)"
              @click="modelActions.remove(m.id)"
            >
              {{ tt('Delete') }}
            </UiButton>
            <UiButton
              v-else
              size="sm"
              :disabled="m.unsupported || pending.models.has(m.id)"
              :title="m.unsupported ? tt('Not available for this computer') : undefined"
              @click="modelActions.download(m.id)"
            >
              {{ tt('Download') }}
            </UiButton>
          </li>
        </ul>
      </div>
      <p
        v-if="!providerRows.length"
        class="m-0 px-3 py-3 text-[12px] text-muted"
      >
        {{ tt('No providers.') }}
      </p>
    </div>
  </UiSettingsSection>
</template>
