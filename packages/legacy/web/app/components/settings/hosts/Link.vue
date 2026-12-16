<script setup lang="ts">
import type { StartChatLinkResponse } from '~/gen/harness/chat/v1/chat_pb'

defineProps<{ link: StartChatLinkResponse, personal?: boolean }>()
</script>

<template>
  <div
    class="border-t border-default py-2.5 pr-3 pl-[52px] text-[11.5px] text-muted"
  >
    <template v-if="link.deepLink">
      {{ personal ? tt('Open this link within 15 minutes:') : tt('Open this link within 15 minutes, or send the bot:') }}
      <a
        :href="link.deepLink"
        target="_blank"
        rel="noopener noreferrer"
        class="text-accent underline select-all"
      >{{ link.deepLink }}</a>
      <code
        v-if="!personal"
        class="text-strong select-all"
      >/start {{ link.code }}</code>
    </template>
    <template v-else>
      {{ tt('Send this to the app within 15 minutes:') }} <code class="text-strong select-all">link {{ link.code }}</code>
    </template>
  </div>
</template>
