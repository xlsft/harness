<script setup lang="ts">
// Permission request (Tool.dc.html "permission"): accent-framed card with the command, the reason and
// Allow (1) / Always for <rule> (2) / Deny (esc). Keys 1, 2 and Esc answer while it is pending.
// Once resolved (PermissionResolved) it collapses to one muted line.
import { useRequestReply } from '~/composables/transcript/useRequestReply'
import type { PermissionItem } from '~/lib/session/types'

const props = defineProps<{ item: PermissionItem, sessionId: string }>()
const store = useSessionStore()
const { send, busy, error } = useRequestReply(() => props.item)

const command = computed(() => {
  const i = props.item.input
  return String(i.command ?? i.file_path ?? i.notebook_path ?? i.url ?? i.pattern ?? JSON.stringify(i))
})
const rule = computed(() => props.item.suggestedRules[0] ?? '')
const ruleLabel = computed(() => rule.value.replace(/^\w+\((.*)\)$/, '$1') || props.item.toolName)
const pending = computed(() => props.item.state === 'pending')

function answer(d: 'allow' | 'always' | 'deny') {
  if (!pending.value) return
  const selected = d === 'always' ? rule.value : ''
  const explanation = d === 'always'
    ? tt('Always allow this rule?\n{0}', [selected || props.item.toolName])
    : d === 'allow' ? tt('Allow this operation once?\n{0}', [command.value]) : tt('Deny this operation?\n{0}', [command.value])
  void send(explanation, () => store.respondToPermission(props.sessionId, props.item.id, d, selected))
}

defineShortcuts(computed(() => pending.value && !busy.value
  ? { 1: () => answer('allow'), 2: () => answer('always'), escape: { usingInput: true, handler: () => answer('deny') } }
  : {}))

const resolved = computed(() => ({
  allowed: { text: 'Allowed', cls: 'text-ok' },
  allowed_always: { text: 'Always allowed', cls: 'text-ok' },
  denied: { text: 'Denied', cls: 'text-bad' },
  pending: { text: '', cls: '' }
}[props.item.state]))
</script>

<template>
  <UiCard
    v-if="pending"
    tone="accent"
    icon="shield"
    :title="tt('Allow {0}?', [item.toolName])"
    :status="tt('waiting')"
  >
    <template #header>
      <span
        v-if="item.agentName"
        class="truncate border border-default px-[5px] text-[11px] text-muted"
      >{{ tt('agent: {0}', [item.agentName]) }}</span>
    </template>
    <code class="block border border-default bg-default px-2.5 py-[7px] break-all text-strong">{{ command }}</code>
    <span
      v-if="item.reason"
      class="text-muted"
    >{{ item.reason }}</span>
    <p
      v-if="error"
      class="text-bad"
      role="alert"
    >
      {{ error }}
    </p>
    <div class="flex flex-wrap gap-2">
      <UiButton
        variant="primary"
        size="lg"
        :disabled="busy"
        @click="answer('allow')"
      >
        {{ tt('Allow') }} <span class="opacity-70">1</span>
      </UiButton>
      <UiButton
        size="lg"
        :disabled="busy"
        @click="answer('always')"
      >
        {{ tt('Always for {0}', [ruleLabel]) }} <span class="text-muted">2</span>
      </UiButton>
      <UiButton
        size="lg"
        :disabled="busy"
        @click="answer('deny')"
      >
        {{ tt('Deny') }} <span class="text-muted">{{ tt('esc') }}</span>
      </UiButton>
    </div>
  </UiCard>
  <div
    v-else
    class="flex items-center gap-[9px] text-[12px] text-muted"
  >
    <UiIcon
      name="shield"
      :size="14"
      :class="resolved.cls"
    />
    <span :class="resolved.cls">{{ resolved.text }}</span>{{ item.toolName }}
    <span class="truncate text-toned">{{ command }}</span>
    <span class="flex-1" />
    <span
      v-if="item.resolvedBy"
      class="shrink-0"
    >{{ tt('by {0}', [item.resolvedBy]) }}</span>
  </div>
</template>
