<script setup lang="ts">
// Row under a user message: its delivery state with a relative time on the left (queued with its place in the
// queue, sending, one check when the client accepted it, two checks once the agent read it), then the actions
// (lib/session/delivery.ts decides which). The transcript shows the row on hover, and always on the last message.
import { isWaiting, messageActions, type Delivery } from '~/lib/session/delivery'

const props = defineProps<{
  delivery: Delivery
  // ms; 0 when unknown.
  at: number
  // Place among the waiting messages and how many wait (the place shows when more than one does).
  position?: number
  waiting?: number
  emptyText?: boolean
  busy: boolean
  readOnly: boolean
  visible: boolean
  // What the session's engine cannot do (SessionMeta.unsupported).
  unsupported?: string[]
}>()
const emit = defineEmits<{ copy: [], rewind: [], fork: [], cancel: [], sendNow: [] }>()

const now = useNow()
const actions = computed(() => messageActions(props.delivery, { busy: props.busy, readOnly: props.readOnly, unsupported: props.unsupported }))
const label = computed(() => {
  switch (props.delivery) {
    case 'queued': return (props.waiting ?? 0) > 1 && props.position ? `queued · ${props.position} of ${props.waiting}` : 'queued'
    case 'held': return 'held until limits return'
    case 'sending': return 'sending'
    case 'sent': return 'sent'
    default: return 'read'
  }
})
const ago = computed(() => props.at ? formatAgo(now.value - props.at) : '')
const title = computed(() => props.at ? new Date(props.at).toLocaleString() : undefined)

const buttons = computed(() => [
  { key: 'sendNow', run: () => emit('sendNow'), icon: 'arrow-right' as const, label: tt('Send now'), state: actions.value.sendNow, hint: tt('Stop the turn and send this now') },
  { key: 'cancel', run: () => emit('cancel'), icon: 'close' as const, label: tt('Cancel'), state: actions.value.cancel, hint: tt('Remove from the queue') },
  { key: 'copy', run: () => emit('copy'), icon: 'copy' as const, label: tt('Copy'), state: props.emptyText ? 'disabled' : actions.value.copy, hint: props.emptyText ? tt('No text to copy') : tt('Copy the message') },
  { key: 'rewind', run: () => emit('rewind'), icon: 'history' as const, label: tt('Rewind'), state: actions.value.rewind, hint: actions.value.rewindHint || 'Rewind code and conversation to before this message' },
  { key: 'fork', run: () => emit('fork'), icon: 'branch' as const, label: tt('Fork'), state: actions.value.fork, hint: tt('Fork into a sub-session from here') }
].filter(b => b.state !== 'hidden'))
</script>

<template>
  <div
    class="flex h-6 items-center justify-end gap-1 self-end text-[11px] text-muted transition-opacity"
    :class="visible ? 'opacity-100' : 'pointer-events-none opacity-0 group-hover/msg:pointer-events-auto group-hover/msg:opacity-100 group-focus-within/msg:pointer-events-auto group-focus-within/msg:opacity-100'"
    data-message-actions
  >
    <span
      class="mr-1 inline-flex items-center gap-1"
      :title="title"
      :data-delivery="delivery"
    >
      <UiIcon
        v-if="isWaiting(delivery) || delivery === 'sending'"
        name="clock"
        :size="12"
      />
      <UiIcon
        v-else-if="delivery === 'sent'"
        name="check"
        :size="12"
      />
      <span
        v-else
        class="relative inline-flex w-[17px] text-accent"
        aria-hidden="true"
      >
        <UiIcon
          name="check"
          :size="12"
        />
        <UiIcon
          name="check"
          :size="12"
          class="absolute left-[5px]"
        />
      </span>
      <span
        v-if="delivery === 'read' || delivery === 'sent'"
        class="sr-only"
      >{{ label }}</span>
      <span v-else>{{ label }}</span>
      <span v-if="ago">{{ delivery !== 'read' && delivery !== 'sent' ? '·' : '' }} {{ ago }}</span>
    </span>
    <span
      v-for="b in buttons"
      :key="b.key"
      :title="b.state === 'disabled' ? b.hint : undefined"
    >
      <UiIconButton
        :icon="b.icon"
        :label="b.label"
        :size="24"
        :icon-size="13"
        :tooltip="b.hint"
        :disabled="b.state === 'disabled'"
        :data-action="b.key"
        @click="b.run"
      />
    </span>
  </div>
</template>
