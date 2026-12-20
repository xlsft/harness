<script setup lang="ts">
import { useCopyFeedback } from '~/composables/platform/useCopyText'

const props = defineProps<{ username: string }>()
const { copy, copied } = useCopyFeedback(2000)
const invite = computed(() => 'https://t.me/botinvite/' + props.username)
</script>

<template>
  <UiSettingsRow
    :label="tt('Invite users')"
    variant="wide"
  >
    <template #description>
      <span class="set-desc break-all select-all">{{ invite }}</span>
    </template>
    <UiButton
      size="md"
      class="shrink-0"
      @click="copy(invite)"
    >
      {{ copied ? tt('Copied') : tt('Copy link') }}
    </UiButton>
  </UiSettingsRow>
</template>
