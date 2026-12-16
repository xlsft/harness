<script setup lang="ts">
import { useLocalModels } from '~/composables/settings/useLocalModels'
import type { LocalModel } from '~~/modules/rpc/runtime/localModels'

const { state, loading, refreshing, error, reachable, offline, adding, draft, addingPending, busy, pullName, pulling, methods } = useLocalModels()

const gb = (n: number) => n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`
const ctx = (n: number) => n >= 1000 ? `${Math.round(n / 1000)}k context` : ''
function details(m: LocalModel) {
  return [m.parameterSize, m.quantization, m.sizeBytes ? gb(m.sizeBytes) : '', ctx(m.contextWindow), m.tools === false ? 'no tools' : '', m.vision ? 'vision' : '', m.thinking ? 'thinking' : ''].filter(Boolean).join(' · ')
}
</script>

<template>
  <section
    :aria-label="tt('Models on this computer')"
    class="mb-8 flex flex-col"
  >
    <div class="mb-1 flex items-center gap-2">
      <h3 class="m-0 flex-1 text-[13px] font-semibold text-strong">
        {{ tt('On this computer') }}
      </h3>
      <UiButton
        size="sm"
        :disabled="refreshing || state.disabledByPolicy"
        @click="methods.refresh"
      >
        {{ refreshing ? tt('Looking…') : tt('Look again') }}
      </UiButton>
    </div>
    <p class="m-0 mb-3 text-[12px] text-muted">
      {{ tt('Model servers running on this machine, called directly by this computer. Free, offline, and never synced to your other devices.') }}
    </p>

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
    <p
      v-if="loading"
      class="m-0 py-2 text-[12.5px] text-muted"
    >
      {{ tt('Looking for model servers…') }}
    </p>
    <p
      v-else-if="state.disabledByPolicy"
      class="m-0 border border-default px-3 py-2.5 text-[12px] text-muted"
    >
      {{ tt('Your administrator turned off local models.') }}
    </p>

    <div
      v-else
      class="overflow-hidden border border-default"
    >
      <div
        v-for="(p, i) in reachable"
        :key="p.id"
        class="flex flex-col"
        :class="i > 0 && 'border-t border-default'"
      >
        <div class="flex items-center gap-3 px-3 py-2.5">
          <UiMonogram
            :text="p.name.slice(0, 2).toUpperCase()"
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
          <UiButton
            v-if="!p.builtin"
            size="sm"
            tone="danger"
            :disabled="busy(p.id)"
            @click="methods.remove(p)"
          >
            {{ tt('Remove') }}
          </UiButton>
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
            <UiButton
              v-if="p.kind === 'ollama'"
              size="sm"
              tone="danger"
              :disabled="busy(p.id)"
              @click="methods.deleteModel(p, m)"
            >
              {{ tt('Delete') }}
            </UiButton>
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

      <!-- Custom endpoint -->
      <SettingsAddRow
        v-model:open="adding"
        :class="reachable.length > 0 && 'border-t border-default'"
        :title="tt('Custom endpoint')"
        :description="tt('Any OpenAI-compatible server, on this machine or your network.')"
        :action="tt('Add')"
        dim
      >
        <SettingsProviderForm
          :shared="false"
          :can-share="false"
          :busy="addingPending"
          :ready="/^https?:\/\/.+/.test(draft.baseUrl.trim())"
          :action="tt('Add')"
          :aria-label="tt('Custom endpoint')"
          class="pl-[52px]"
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
      </SettingsAddRow>

      <p
        v-if="offline.length"
        class="m-0 border-t border-default px-3 py-2 text-[11.5px] text-muted"
      >
        {{ tt('Not running: {0}. Start one and press Look again.', [offline.map(p => p.name).join(', ')]) }}
      </p>
    </div>
  </section>
</template>
