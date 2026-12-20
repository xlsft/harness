<script setup lang="ts">
import { useLocalModels } from '~/composables/settings/useLocalModels'
import type { LocalModel } from '~~/modules/rpc/runtime/localModels'

const { state, loading, refreshing, error, adding, draft, addingPending, busy, pullName, pulling, methods } = useLocalModels()

const query = ref<string>()
const selected = ref<string>()
const current = computed(() => state.value.providers.find(p => p.id === selected.value))
const matches = computed(() => state.value.providers.filter(p => p.name.toLowerCase().includes(query.value?.trim().toLowerCase() ?? '')))
const gb = (n: number) => n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`
const ctx = (n: number) => n >= 1000 ? `${Math.round(n / 1000)}k context` : ''
function details(m: LocalModel) {
  return [m.parameterSize, m.quantization, m.sizeBytes ? gb(m.sizeBytes) : '', ctx(m.contextWindow), m.tools === false ? 'no tools' : '', m.vision ? 'vision' : '', m.thinking ? 'thinking' : ''].filter(Boolean).join(' · ')
}
</script>

<template>
  <section
    :aria-label="tt('Models on this computer')"
    class="flex min-h-0 flex-1 flex-col"
  >
    <SettingsProviderFilter
      v-if="!current && !adding"
      v-model="query"
      refreshable
      :refreshing="refreshing || state.disabledByPolicy"
      @refresh="methods.refresh"
    />
    <UiNotice
      v-if="error"
      variant="error"
      appearance="outline"
      class="mb-3"
      :dismiss-label="tt('Dismiss')"
      @dismiss="error = ''"
    >
      {{ error }}
    </UiNotice>
    <SettingsLoader
      v-if="loading"
      inline
    />
    <p
      v-else-if="state.disabledByPolicy"
      class="m-0 border border-default px-3 py-2.5 text-[12px] text-muted"
    >
      {{ tt('Your administrator turned off local models.') }}
    </p>

    <template v-else-if="!current && !adding">
      <div class="min-h-0 flex-1 overflow-y-auto px-3 pb-2">
        <SettingsProviderEntry
          v-for="p in matches"
          :key="p.id"
          :name="p.name"
          :logo="p.name"
          icon="server"
          @click="selected = p.id"
        />
        <p
          v-if="!matches.length"
          class="p-3 text-xs text-muted"
        >
          {{ tt('No available providers match.') }}
        </p>
      </div>
      <SettingsProviderEntry
        footer
        icon="plus"
        :name="tt('Custom endpoint')"
        @click="adding = true"
      />
    </template>
    <div
      v-else
      class="min-h-0 flex-1 overflow-y-auto"
    >
      <div class="flex items-center gap-2 px-5 py-3">
        <UiIconButton
          icon="arrow-left"
          :label="tt('Back')"
          :disabled="addingPending"
          @click="selected = undefined; adding = false"
        />
        <span class="flex-1 text-sm text-strong">{{ adding ? tt('Custom endpoint') : tt('Local providers') }}</span>
        <UiIconButton
          v-if="current"
          icon="refresh"
          :label="tt('Refresh')"
          :disabled="refreshing"
          @click="methods.refresh"
        />
      </div>
      <div
        v-for="p in current ? [current] : []"
        :key="p.id"
        class="flex flex-col"
      >
        <div class="flex items-center gap-3 px-5 py-2">
          <UiMonogram
            icon="server"
            :dim="!p.enabled || !p.reachable"
          />
          <span class="flex min-w-0 flex-1 flex-col gap-0.5">
            <span class="flex items-center gap-2 text-[12.5px] text-strong">
              {{ p.name }}
              <span
                class="text-[11px]"
                :class="p.reachable ? 'text-ok' : 'text-muted'"
              >{{ !p.enabled ? 'off' : p.reachable ? 'running' : 'not running' }}</span>
              <span
                v-if="p.version"
                class="text-[11px] text-muted"
              >{{ p.version }}</span>
            </span>
            <span class="truncate text-[11.5px] text-muted">{{ p.baseUrl }}<template v-if="!p.reachable && p.error">
              · {{ p.error }}
            </template></span>
          </span>
          <SettingsProviderRemove
            v-if="!p.builtin"
            :disabled="busy(p.id)"
            :target="p.name || p.baseUrl"
            :action="tt('Remove')"
            :warning="tt('This removes the local endpoint.')"
            :remove="() => methods.remove(p)"
          />
          <UiToggle
            :model-value="p.enabled"
            :label="tt('Use {0}', [p.name])"
            :disabled="busy(p.id)"
            @update:model-value="methods.toggle(p)"
          />
        </div>

        <ul
          v-if="p.enabled && p.models.length"
          class="m-0 flex list-none flex-col border-t border-default p-0"
        >
          <li
            v-for="m in p.models"
            :key="m.id"
            class="flex items-center gap-3 py-2 pr-3 pl-[52px] text-[12px]"
          >
            <span class="flex min-w-0 flex-1 flex-col gap-0.5">
              <span class="truncate text-strong">{{ m.displayName || m.name }}</span>
              <span class="truncate text-[11.5px] text-muted">{{ details(m) }}</span>
            </span>
            <SettingsProviderRemove
              v-if="p.kind === 'ollama'"
              :disabled="busy(p.id)"
              :target="m.displayName || m.name"
              :action="tt('Delete')"
              :warning="tt('This removes the model from this device.')"
              :remove="() => methods.deleteModel(p, m)"
            />
          </li>
        </ul>

        <form
          v-if="p.kind === 'ollama' && p.enabled && p.reachable"
          class="flex items-center gap-2 border-t border-default py-2 pr-3 pl-[52px]"
          @submit.prevent="methods.pull(p)"
        >
          <template v-if="pulling?.provider === p.id">
            <span class="min-w-0 flex-1 truncate text-[12px] text-muted">{{ pulling.model }} · {{ pulling.status }}</span>
            <span class="flex w-[120px] shrink-0 items-center gap-2 text-[11px] text-muted tabular-nums">
              <span class="h-1 flex-1 bg-raised">
                <span
                  class="block h-full bg-accent"
                  :style="{ width: `${pulling.percent}%` }"
                />
              </span>{{ pulling.percent }}%
            </span>
          </template>
          <template v-else>
            <UiInput
              v-model="pullName"
              :placeholder="tt('Model to pull, e.g. qwen3:8b')"
              :aria-label="tt('Ollama model to pull')"
              autocapitalize="off"
              autocorrect="off"
              spellcheck="false"
              size="regular"
              class="min-w-0 bg-default flex-1"
            />
            <UiButton
              size="md"
              type="submit"
              :disabled="!!pulling || !pullName.trim()"
            >
              {{ tt('Pull') }}
            </UiButton>
          </template>
        </form>
      </div>

      <p
        v-if="current && !current.reachable"
        class="px-5 py-3 text-xs text-muted"
      >
        {{ tt('Start {0} on this computer, then refresh.', [current.name]) }}
      </p>
      <SettingsProviderForm
        v-if="adding"
        :shared="false"
        :can-share="false"
        :busy="addingPending"
        :ready="/^https?:\/\/.+/.test(draft.baseUrl.trim())"
        :action="tt('Add')"
        :aria-label="tt('Custom endpoint')"

        @submit="methods.add"
        @cancel="adding = false"
      >
        <div class="flex gap-2 max-sm:flex-col">
          <div class="w-40 max-sm:w-full">
            <UiField
              v-model="draft.name"
              compact
              :label="tt('Name')"
              :placeholder="tt('Name')"
            />
          </div>
          <UiField
            v-model="draft.baseUrl"
            compact
            :label="tt('Base URL')"
            placeholder="http://192.168.1.10:8000/v1"
            autocapitalize="off"
            spellcheck="false"
          />
        </div>
        <UiField
          v-model="draft.apiKey"
          compact
          :label="tt('API key')"
          type="password"
          autocomplete="off"
          :placeholder="tt('API key (optional, kept on this computer)')"
        />
      </SettingsProviderForm>
    </div>
  </section>
</template>
