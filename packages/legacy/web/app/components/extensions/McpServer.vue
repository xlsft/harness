<script setup lang="ts">
import { ApprovalState, McpServerSource, McpServerState, needsDecision, TRANSPORT_LABELS, transportName, type InspectMcpServerResponse, type McpServerEntry } from '~/lib/mcp/types'
import { useConnectorServer } from '~/composables/extensions/useConnectorServer'

const props = defineProps<{
  entry: McpServerEntry
  folder: string
  inspection?: InspectMcpServerResponse
  inspecting: boolean
}>()
const emit = defineEmits<{ changed: [], edit: [], failed: [message: string] }>()
const { server, state, connected, signInAvailable, busy, signIn, signingIn, actions } = useConnectorServer(
  props, () => emit('changed'), message => emit('failed', message)
)
const toolCount = computed(() => props.inspection?.tools.length ?? 0)
const failed = computed(() => props.inspection?.error ?? '')

const RULES: { value: string, label: string }[] = [
  { value: 'none', label: tt('Default') },
  { value: 'allow', label: tt('Allow') },
  { value: 'ask', label: tt('Ask') },
  { value: 'deny', label: tt('Deny') }
]
</script>

<template>
  <div class="flex flex-col border border-default">
    <div class="flex flex-wrap items-center gap-3 px-3 py-2.5">
      <div class="flex min-w-0 flex-1 flex-col gap-0.5">
        <span class="flex items-center gap-2 text-[12.5px] text-strong">
          {{ server.name }}
          <span
            class="text-[11px]"
            :class="{ 'text-ok': state.tone === 'ok', 'text-bad': state.tone === 'bad', 'text-muted': state.tone === 'muted' }"
          >{{ state.label }}</span>
          <span
            v-if="inspecting"
            class="text-[11px] text-muted"
          >{{ tt('connecting…') }}</span>
          <span
            v-else-if="inspection?.connected"
            class="text-[11px] text-muted"
          >{{ toolCount === 1 ? tt('1 tool') : tt('{0} tools', [toolCount]) }}</span>
          <span
            v-else-if="failed"
            class="text-[11px] text-bad"
          >{{ tt('cannot connect') }}</span>
        </span>
        <span class="truncate text-[11.5px] text-muted">{{ entry.managedBy }} · {{ TRANSPORT_LABELS[transportName(server.transport)] }} · {{ entry.launchSummary }}</span>
        <span
          v-if="entry.stateDetail"
          class="text-[11.5px] text-muted"
        >{{ entry.stateDetail }}</span>
      </div>

      <template v-if="needsDecision(entry)">
        <UiButton
          size="sm"
          variant="primary"
          :disabled="busy"
          @click="actions.approve(true)"
        >
          {{ tt('Allow') }}
        </UiButton>
        <UiButton
          v-if="entry.state !== McpServerState.DENIED"
          size="sm"
          :disabled="busy"
          @click="actions.approve(false)"
        >
          {{ tt('Deny') }}
        </UiButton>
      </template>
      <UiButton
        v-if="signInAvailable && !connected && entry.state === McpServerState.NEEDS_AUTH"
        size="sm"
        variant="primary"
        :disabled="signingIn"
        @click="signIn"
      >
        {{ signingIn ? tt('Waiting for sign-in…') : tt('Sign in') }}
      </UiButton>
      <UiToggle
        v-if="entry.canEdit"
        :model-value="server.enabled"
        :label="tt('Use {0}', [server.name])"
        :disabled="busy"
        @update:model-value="actions.toggle"
      />
    </div>

    <div
      class="flex flex-col gap-3 border-t border-default px-3 py-3 text-[12px]"
    >
      <UiNotice
        v-if="failed"
        variant="error"
        appearance="plain"
      >
        {{ failed }}
      </UiNotice>
      <p
        v-if="inspection?.serverName"
        class="m-0 text-muted"
      >
        {{ tt('Reports itself as {0} {1}.', [inspection.serverName, inspection.serverVersion]) }}
        <template v-if="inspection.instructionsChars > 0n">
          {{ tt('Gives the agent {0} characters of instructions, within a size limit.', [inspection.instructionsChars]) }}
        </template>
      </p>
      <p
        v-if="server.auth?.account"
        class="m-0 text-muted"
      >
        {{ tt('Signed in as {0}.', [server.auth.account]) }}
      </p>
      <p
        v-if="server.secrets.length"
        class="m-0 text-muted"
      >
        {{ tt('Secrets: {0}.', [server.secrets.map(s => s.hasValue ? s.name : `${s.name} (not set)`).join(', ')]) }}
      </p>

      <div
        v-if="inspection?.tools.length"
        class="flex flex-col"
      >
        <div class="mb-1 flex items-center gap-2 text-strong">
          <span class="flex-1">{{ tt('Tools') }}</span>
          <span class="text-[11px] text-muted">{{ tt('Whole server') }}</span>
          <div class="w-[110px] shrink-0">
            <UiSelect
              :model-value="'none'"
              :options="RULES"
              :disabled="busy"
              :aria-label="tt('Rule for every tool of {0}', [server.name])"
              @update:model-value="(v: string) => actions.setRule('', v)"
            />
          </div>
        </div>
        <div
          v-for="t in inspection.tools"
          :key="t.name"
          class="flex items-center gap-2 border-t border-default py-1.5"
        >
          <span class="flex min-w-0 flex-1 flex-col">
            <span class="truncate text-strong">{{ t.title || t.name }}</span>
            <span class="truncate text-[11.5px] text-muted">{{ t.description }}</span>
          </span>
          <div class="w-[110px] shrink-0">
            <UiSelect
              :model-value="t.rule || 'none'"
              :options="RULES"
              :disabled="busy"
              :aria-label="tt('Rule for {0}', [t.name])"
              @update:model-value="(v: string) => actions.setRule(t.name, v)"
            />
          </div>
        </div>
      </div>

      <div
        v-if="inspection?.prompts.length"
        class="flex flex-col gap-0.5"
      >
        <span class="text-strong">{{ tt('Prompts') }}</span>
        <span
          v-for="p in inspection.prompts"
          :key="p.name"
          class="text-muted"
        >{{ tt('/mcp__{0}__{1}', [server.name, p.name]) }}<template v-if="p.description"> · {{ p.description }}</template></span>
      </div>
      <div
        v-if="inspection?.resources.length"
        class="flex flex-col gap-0.5"
      >
        <span class="text-strong">{{ tt('Resources') }}</span>
        <span
          v-for="r in inspection.resources"
          :key="r.uri || r.uriTemplate"
          class="truncate text-muted"
        >{{ r.uri || r.uriTemplate }}<template v-if="r.description"> · {{ r.description }}</template></span>
      </div>
      <p
        v-if="server.deniedTools.length || server.allowedTools.length"
        class="m-0 text-muted"
      >
        <template v-if="server.allowedTools.length">
          {{ tt('Only these tools exist: {0}.', [server.allowedTools.join(', ')]) }}
        </template>
        <template v-if="server.deniedTools.length">
          {{ tt('Hidden by whoever manages it: {0}.', [server.deniedTools.join(', ')]) }}
        </template>
      </p>

      <div class="flex flex-wrap items-center gap-2">
        <UiButton
          v-if="entry.canEdit"
          size="sm"
          @click="emit('edit')"
        >
          {{ tt('Edit') }}
        </UiButton>
        <UiButton
          v-if="signInAvailable && connected"
          size="sm"
          :disabled="signingIn"
          @click="signIn"
        >
          {{ signingIn ? tt('Waiting for sign-in…') : tt('Reconnect') }}
        </UiButton>
        <UiButton
          v-if="signInAvailable && connected"
          size="sm"
          :disabled="busy"
          @click="actions.signOut"
        >
          {{ tt('Sign out') }}
        </UiButton>
        <UiButton
          v-if="entry.approval === ApprovalState.APPROVED && entry.source === McpServerSource.PROJECT"
          size="sm"
          :disabled="busy"
          @click="actions.approve(false)"
        >
          {{ tt('Stop allowing') }}
        </UiButton>
        <SettingsProviderRemove
          v-if="entry.canRemove"
          :key="server.id"
          :disabled="busy"
          :target="server.name"
          :action="tt('Remove')"
          :warning="tt('Remove the connector {0}?', [server.name])"
          :remove="actions.remove"
        />
      </div>
    </div>
  </div>
</template>
