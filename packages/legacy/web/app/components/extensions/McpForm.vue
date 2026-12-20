<script setup lang="ts">
import { useConnectorForm } from '~/composables/extensions/useConnectorForm'
import type { McpServerEntry } from '~/lib/mcp/types'
import type { ConnectorOption } from '~/lib/extensions/types'

const props = defineProps<{ serverOnly?: boolean, entry: McpServerEntry | null, canManageOrg: boolean, initial?: ConnectorOption | null }>()
const emit = defineEmits<{ saved: [], cancel: [] }>()
const {
  draft, editing, local, transports, sourceOptions, sourceValue, stored, toggleRemoval, submit, pending, error
} = useConnectorForm(props, () => emit('saved'))
const more = ref<boolean>(false)
</script>

<template>
  <form
    class="flex min-w-0 flex-col gap-4 text-xs"
    :aria-label="editing ? tt('Edit {0}', [entry?.server?.name]) : tt('Add an MCP server')"
    @submit.prevent="submit"
  >
    <UiNotice
      v-if="error"
      variant="error"
      appearance="outline"
    >
      {{ error }}
    </UiNotice>
    <UiField
      v-model="draft.name"
      :label="tt('Name')"
      required
      autocomplete="off"
      spellcheck="false"
    />
    <div class="flex flex-col gap-1">
      <span class="text-muted">{{ tt('How to reach it') }}</span>
      <UiSelect
        v-model="draft.transport"
        :options="transports"
        :disabled="editing || serverOnly"
        :aria-label="tt('Transport')"
      />
    </div>
    <div
      v-if="!editing && !serverOnly"
      class="flex flex-col gap-1"
    >
      <span class="text-muted">{{ tt('Where it goes') }}</span>
      <UiSelect
        v-model="sourceValue"
        :options="sourceOptions"
        :aria-label="tt('Where the server goes')"
      />
      <span
        v-if="local"
        class="text-[11.5px] text-muted"
      >{{ tt('Stays on this computer; nothing about it goes to the xlsft`s harness server. It can reach localhost, and you approve it by adding it.') }}</span>
    </div>

    <template v-if="draft.transport === 'stdio'">
      <UiField
        v-model="draft.command"
        :label="tt('Command')"
        required
        spellcheck="false"
        placeholder="npx"
      />
      <UiField
        v-model="draft.args"
        :label="tt('Arguments, one per line')"
        multiline
        spellcheck="false"
      />
      <UiField
        v-model="draft.env"
        :label="tt('Environment, NAME=value per line. Refer to secrets as ${secret:NAME}')"
        multiline
        spellcheck="false"
      />
    </template>
    <template v-else>
      <UiField
        v-model="draft.url"
        :label="tt('URL')"
        required
        spellcheck="false"
        placeholder="https://example.com/mcp"
      />
      <UiField
        v-model="draft.headers"
        :label="tt('Headers, Name: value per line. Refer to secrets as ${secret:NAME}')"
        multiline
        spellcheck="false"
      />
      <UiField
        v-if="local"
        v-model="draft.headersHelper"
        :label="tt('Headers helper: a command on this device that prints a JSON object of headers')"
        spellcheck="false"
      />
    </template>

    <div class="flex flex-col gap-1">
      <UiField
        v-model="draft.secrets"
        :label="tt('Secrets to set, NAME=value per line. They are stored encrypted and never shown again')"
        multiline
        spellcheck="false"
        autocomplete="off"
      />
      <span
        v-for="s in stored"
        :key="s.name"
        class="flex items-center gap-2 text-muted"
      >
        <span :class="draft.removeSecrets.includes(s.name) && 'line-through'">{{ s.name }}</span>
        <span>{{ s.hasValue ? 'set' : 'not set' }}</span>
        <UiButton
          v-if="s.hasValue"
          size="xs"
          @click="toggleRemoval(s.name)"
        >
          {{ draft.removeSecrets.includes(s.name) ? tt('Keep') : tt('Remove') }}
        </UiButton>
      </span>
    </div>

    <button
      v-if="!serverOnly"
      type="button"
      class="cursor-pointer self-start border-0 bg-transparent p-0 text-[12px] text-muted underline"
      :aria-expanded="more"
      @click="more = !more"
    >
      {{ more ? tt('Fewer options') : tt('More options') }}
    </button>
    <template v-if="more">
      <UiSettingsRow :label="tt('Always load its tools instead of deferring them behind tool search')">
        <UiToggle
          v-model="draft.alwaysLoad"
          :label="tt('Always load its tools')"
        />
      </UiSettingsRow>
      <UiSettingsRow
        v-if="draft.transport !== 'stdio'"
        :label="tt('Ask the user before every call, whatever the permission mode')"
      >
        <UiToggle
          v-model="draft.requiresInteraction"
          :label="tt('Ask before every call')"
        />
      </UiSettingsRow>
      <UiField
        v-model="draft.toolTimeout"
        :label="tt('Time limit of one tool call, in seconds (default 600)')"
        inputmode="numeric"
      />
      <UiField
        v-model="draft.maxOutputChars"
        :label="tt('Largest result given to the model, in characters (default 100000)')"
        inputmode="numeric"
      />
      <UiField
        v-model="draft.allowedTools"
        :label="tt('Only these tools exist, names or patterns with * (empty: all)')"
        spellcheck="false"
      />
      <UiField
        v-model="draft.deniedTools"
        :label="tt('These tools do not exist')"
        spellcheck="false"
      />
      <template v-if="draft.transport !== 'stdio' && !local">
        <UiField
          v-model="draft.oauthClientId"
          :label="tt('OAuth client id, when the provider has no dynamic registration')"
          spellcheck="false"
        />
        <UiField
          v-model="draft.oauthScopes"
          :label="tt('OAuth scopes')"
          spellcheck="false"
        />
      </template>
    </template>

    <div class="flex flex-row-reverse flex-wrap gap-2">
      <UiButton
        type="submit"
        size="md"
        variant="primary"
        :disabled="pending"
      >
        {{ editing ? tt('Save') : tt('Add server') }}
      </UiButton>
      <UiButton
        size="md"
        :disabled="pending"
        @click="emit('cancel')"
      >
        {{ tt('Cancel') }}
      </UiButton>
    </div>
  </form>
</template>
