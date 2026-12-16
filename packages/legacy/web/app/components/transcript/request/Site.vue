<script setup lang="ts">
import { useFormSubmission } from '~/composables/forms/useFormSubmission'
import { useBrowserStore } from '~/stores/browser.store'
import { useConnectionStore } from '~/stores/connection.store'
// The session's browser runs in the user's own Chrome and the agent wants a site it has no grant for. Pages stay out of reach
// until this is answered; once resolved it collapses to one muted line.
import type { BrowserSiteItem } from '~/lib/session/types'
import { BrowserSiteDecision } from '~/gen/harness/agent/v1/real_browser_pb'

const props = defineProps<{ item: BrowserSiteItem, sessionId: string }>()
const browser = useBrowserStore()
const connection = useConnectionStore()

const { submit, run, pending: sending, error } = useFormSubmission(() => respond(BrowserSiteDecision.ALLOW_SESSION))

async function respond(decision: BrowserSiteDecision) {
  await browser.respondToBrowserSite({ sessionId: props.sessionId, requestId: props.item.id, decision })
}

function answer(choice: BrowserSiteDecision) {
  if (props.item.state !== 'pending' || !connection.version) return
  return choice === BrowserSiteDecision.ALLOW_SESSION ? submit() : run(() => respond(choice))
}

const summary = computed(() => {
  if (props.item.state === 'cancelled') return `${props.item.site} was not answered`
  return props.item.answer === 'deny' ? `${props.item.site} refused in your Chrome` : `${props.item.site} allowed in your Chrome`
})
</script>

<template>
  <UiCard
    v-if="item.state === 'pending'"
    tone="accent"
    icon="globe"
    :title="tt('Let the agent use {0} in your Chrome?', [item.site])"
    :status="tt('waiting')"
    role="group"
    :aria-label="tt('Allow {0} in your Chrome?', [item.site])"
  >
    <span class="break-all text-muted select-all">{{ item.url }}</span>
    <span class="text-toned">{{ tt('It would act there with your sign-ins, as you. Other sites still ask.') }}</span>
    <div class="flex flex-wrap gap-2">
      <UiButton
        variant="primary"
        :disabled="sending"
        @click="answer(BrowserSiteDecision.ALLOW_SESSION)"
      >
        {{ tt('Allow for this session') }}
      </UiButton>
      <UiButton
        :disabled="sending"
        @click="answer(BrowserSiteDecision.ALLOW_ALWAYS)"
      >
        {{ tt('Always on this device') }}
      </UiButton>
      <UiButton
        tone="danger"
        :disabled="sending"
        @click="answer(BrowserSiteDecision.DENY)"
      >
        {{ tt('Refuse') }}
      </UiButton>
    </div>
    <UiNotice
      v-if="error"
      variant="error"
      appearance="plain"
    >
      {{ error }}
    </UiNotice>
  </UiCard>
  <div
    v-else
    class="text-[12px] text-muted"
  >
    {{ summary }}
  </div>
</template>
