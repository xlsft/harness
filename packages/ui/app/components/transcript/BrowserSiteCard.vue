<script setup lang="ts">
import { useBrowserStore } from '~/stores/browser.store'
import { useConnectionStore } from '~/stores/connection.store'
// The session's browser runs in the user's own Chrome and the agent wants a site it has no grant for. Pages stay out of reach
// until this is answered; once resolved it collapses to one muted line.
import type { BrowserSiteItem } from '~/lib/session/types'
import type { BrowserSiteAnswer } from '~/lib/browser/types'

const props = defineProps<{ item: BrowserSiteItem, sessionId: string }>()
const browser = useBrowserStore()
const connection = useConnectionStore()

const sending = ref(false)
const error = ref('')

async function answer(a: BrowserSiteAnswer) {
  if (props.item.state !== 'pending' || sending.value || !connection.version) return
  sending.value = true
  error.value = ''
  try {
    await browser.respondToSite(props.sessionId, props.item.id, a)
  } catch (e) {
    error.value = e instanceof Error ? e.message.replace(/^\[\w+\]\s*/, '') : String(e)
  } finally {
    sending.value = false
  }
}

const summary = computed(() => {
  if (props.item.state === 'cancelled') return `${props.item.site} was not answered`
  return props.item.answer === 'deny' ? `${props.item.site} refused in your Chrome` : `${props.item.site} allowed in your Chrome`
})
</script>

<template>
  <div
    v-if="item.state === 'pending'"
    class="border border-accent bg-surface"
    role="group"
    :aria-label="tt('Allow {0} in your Chrome?', [item.site])"
  >
    <div class="flex items-center gap-[9px] border-b border-default px-3 py-2 text-[12.5px]">
      <UiIcon
        name="globe"
        class="text-accent"
      />
      <span class="text-strong">{{ tt('Let the agent use {0} in your Chrome?', [item.site]) }}</span>
      <span class="flex-1" />
      <span class="text-[11px] text-muted">{{ tt('waiting') }}</span>
    </div>
    <div class="flex flex-col gap-2.5 px-3 py-2.5 text-[12.5px]">
      <span class="break-all text-muted">{{ item.url }}</span>
      <span class="text-toned">{{ tt('It would act there with your sign-ins, as you. Other sites still ask.') }}</span>
      <div class="flex flex-wrap gap-2">
        <UiButton
          variant="primary"
          :disabled="sending"
          @click="answer('session')"
        >
          {{ tt('Allow for this session') }}
        </UiButton>
        <UiButton
          :disabled="sending"
          @click="answer('always')"
        >
          {{ tt('Always on this device') }}
        </UiButton>
        <UiButton
          tone="danger"
          :disabled="sending"
          @click="answer('deny')"
        >
          {{ tt('Refuse') }}
        </UiButton>
      </div>
      <span
        v-if="error"
        role="alert"
        class="text-bad"
      >{{ error }}</span>
    </div>
  </div>
  <div
    v-else
    class="text-[12px] text-muted"
  >
    {{ summary }}
  </div>
</template>
