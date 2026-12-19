<script setup lang="ts">
// Plan approval (ExitPlanMode → PlanProposed). Not drawn in the artboards; built from the question and
// permission cards: plan in markdown, Approve and accept edits (1) / Approve, ask for edits (2) / Keep planning (esc).
import { useRequestReply } from '~/composables/transcript/useRequestReply'
import type { PlanItem } from '~/lib/session/types'

const props = defineProps<{ item: PlanItem, sessionId: string }>()
const store = useSessionStore()
const { send, busy, error } = useRequestReply(() => props.item)
const { draft: feedback, clear } = useCardDraft(`plan:${props.sessionId}:${props.item.id}`, () => '')
const pending = computed(() => props.item.state === 'pending')
// The first approval returns to the mode plan mode was entered from; from Ask it accepts edits.
const back = computed(() => {
  const m = store.sessions[props.sessionId]?.prePlanMode
  return m && m !== 'default' && m !== 'plan' ? m : 'accept_edits'
})
// Requested changes keep planning: approving is off while there is feedback.
const changing = computed(() => !!feedback.value.trim())

function answer(d: 'accept_edits' | 'manual' | 'keep_planning') {
  if (!pending.value || (d !== 'keep_planning' && changing.value)) return
  const text = d === 'keep_planning' ? feedback.value : ''
  const explanation = d === 'keep_planning'
    ? text ? tt('Send these plan changes again?\n{0}', [text]) : tt('Ask the agent to keep planning again?')
    : d === 'manual' ? tt('Approve the plan and ask before each edit?') : tt('Approve the plan and return to {0}?', [MODE_LABEL[back.value]])
  void send(explanation, () => store.respondToPlan(props.sessionId, props.item.id, d, text))
}
watch(pending, p => !p && clear())

defineShortcuts(computed(() => pending.value && !busy.value && !changing.value
  ? { 1: () => answer('accept_edits'), 2: () => answer('manual') }
  : {}))

const label = computed(() => ({
  pending: '',
  approved_accept_edits: 'Plan approved',
  approved_manual: 'Plan approved · asking for each edit',
  keep_planning: 'Kept planning'
}[props.item.state]))
</script>

<template>
  <UiCard :tone="pending ? 'info' : 'default'">
    <template #header>
      <span class="border border-cyan px-[5px] text-[11px] text-cyan">{{ tt('plan') }}</span>
      <span class="text-strong">{{ pending ? tt('Ready to code?') : label }}</span>
      <span class="flex-1" />
      <span class="truncate text-[11px] text-muted select-all">{{ item.planFilePath }}</span>
    </template>
    <MarkdownBlock
      chat
      :text="item.plan"
    />
    <template
      v-if="pending"
      #footer
    >
      <p
        v-if="error"
        class="text-bad"
        role="alert"
      >
        {{ error }}
      </p>
      <input
        v-model="feedback"
        :disabled="busy"
        :placeholder="tt('What should change? (keeps planning)')"
        class="border border-default bg-default px-2.5 py-1.5 text-[12.5px] text-strong outline-none placeholder:text-muted focus:border-accent"
        @keydown.enter="changing && answer('keep_planning')"
      >
      <div class="flex flex-wrap gap-2">
        <UiButton
          :variant="changing ? 'outline' : 'primary'"
          size="md"
          :disabled="busy || changing"
          @click="answer('accept_edits')"
        >
          {{ tt('Approve, {0}', [MODE_LABEL[back].toLowerCase()]) }} <span class="opacity-70">1</span>
        </UiButton>
        <UiButton
          size="md"
          :disabled="busy || changing"
          @click="answer('manual')"
        >
          {{ tt('Approve, ask for edits') }} <span class="text-muted">2</span>
        </UiButton>
        <UiButton
          :variant="changing ? 'primary' : 'outline'"
          size="md"
          :disabled="busy"
          @click="answer('keep_planning')"
        >
          {{ changing ? tt('Send changes') : tt('Keep planning') }}
        </UiButton>
      </div>
    </template>
  </UiCard>
</template>
