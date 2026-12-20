<script setup lang="ts">
import { useWebRelayStore } from '~/stores/webRelay.store'

const relay = useWebRelayStore()
const state = ref<{ draft?: string }>({})

const pendingRequest = computed(() => relay.current?.items.find(item =>
  (item.kind === 'question' || item.kind === 'permission' || item.kind === 'plan') && item.state === 'pending'
))

async function send() {
  const text = state.value.draft?.trim()
  if (text && await relay.command(text)) state.value.draft = undefined
}
</script>

<template>
  <SessionFrame
    v-if="relay.current"
    :session="relay.current"
    source="relay"
    :pending-request="relay.state.online ? pendingRequest?.id : undefined"
  >
    <template #header>
      <h2 class="min-w-0 flex-1 truncate font-semibold">
        {{ relay.current.meta.title || relay.current.meta.cwd }}
      </h2>
      <UiButton
        v-if="relay.state.reconnecting"
        @click="relay.follow(relay.current.meta.id)"
      >
        {{ tt('Reconnect') }}
      </UiButton>
      <span v-else-if="relay.state.online === undefined">{{ tt('Connecting…') }}</span>
      <span v-else>{{ relay.state.online ? tt('Online') : tt('Offline') }}</span>
    </template>
    <template #empty>
      <p
        v-if="!relay.current.items.length"
        class="my-auto text-center text-muted"
      >
        {{ relay.state.online === undefined ? tt('Loading…') : tt('No messages yet') }}
      </p>
    </template>
    <template #status>
      <p
        v-if="relay.state.failure"
        role="alert"
        class="p-3 text-center text-sm text-bad"
      >
        {{ relay.state.failure }}
      </p>
      <p
        v-if="relay.state.notice"
        role="status"
        class="p-2 text-center text-xs"
      >
        {{ relay.state.notice }}
      </p>
      <p
        v-if="relay.current.meta.status === 'needs_input' && (!pendingRequest || !relay.state.online)"
        class="p-2 text-center text-sm"
      >
        {{ tt('Review the pending request on the machine running this session.') }}
      </p>
    </template>
    <template
      v-if="relay.state.online && relay.current.meta.status !== 'ended'"
      #composer
    >
      <ComposerBox
        :session-id="relay.current.meta.id"
        text-only
        :commands="[]"
        :files="[]"
        :suggest="async () => []"
        cwd=""
        :placeholder="tt('Message agent')"
        :text="state.draft ?? ''"
        :sending="relay.state.pending"
        :busy="relay.current.meta.status === 'working'"
        @update:text="state.draft = $event"
        @submit="send"
        @stop="relay.command()"
      >
        <template #bottom>
          <span class="truncate text-xs text-muted">{{ relay.current.meta.deviceName }} · {{ relay.current.meta.model }}</span>
        </template>
      </ComposerBox>
    </template>
  </SessionFrame>
</template>
