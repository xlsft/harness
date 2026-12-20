<script setup lang="ts">
import type { SessionState } from '~/lib/session/types'

defineProps<{ session: SessionState, source?: 'chat' | 'relay', readOnly?: boolean, center?: boolean, pendingRequest?: string }>()
const styles = useStylesStore()
</script>

<template>
  <PageHeader
    bordered
    class="relative flex-nowrap"
  >
    <slot name="header">
      <SessionHeader :session="session" />
    </slot>
  </PageHeader>
  <TranscriptFrame
    v-if="!source || session.items.length"
    :source="source"
    :pending-request="pendingRequest"
    :view="styles.view(session.meta.id)"
    :session="session"
    class="min-h-0 flex-1"
  />
  <slot
    v-else
    name="empty"
  />
  <slot name="status" />
  <!-- Over the chat's last 24px, so the chat scrolls behind the top of the text box -->
  <div
    v-if="!source || $slots.composer"
    :class="center ? 'flex min-h-0 flex-1 flex-col justify-center-safe overflow-y-auto px-5 py-5' : 'pointer-events-none relative z-10 -mt-6 shrink-0 px-5 pb-3'"
  >
    <div class="pointer-events-auto mx-auto flex w-full max-w-[790px] flex-col gap-1.5">
      <slot name="composer">
        <RemoteNotice
          v-if="readOnly"
          :session="session"
        />
        <ComposerFrame
          v-else
          :session="session"
        />
      </slot>
    </div>
  </div>
</template>
