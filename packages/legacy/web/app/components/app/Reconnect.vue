<script setup lang="ts">
import { useAccountSession } from '~/composables/account/useAccountSession'
import { errorText } from '~/lib/error'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'

defineProps<{ web?: boolean }>()
const account = useAccountSession()
const confirming = ref(false)
const pending = ref(false)
const error = ref('')
const connection = useConnectionStore()
const offline = ref(false)
const panel = ref<HTMLDialogElement>()

let stop: (() => void) | undefined

async function disconnect() {
  if (pending.value || !offline.value) return
  if (account.desktop && !confirming.value) {
    confirming.value = true
    return
  }
  pending.value = true
  error.value = ''
  try {
    await account.disconnect()
  } catch (cause) {
    error.value = errorText(cause)
    pending.value = false
  }
}

function block(event: Event) {
  if (!offline.value) return
  if (event.target instanceof Node && panel.value?.contains(event.target)) {
    if (event instanceof KeyboardEvent && ['Tab', 'Enter', ' '].includes(event.key) && !event.metaKey && !event.ctrlKey && !event.altKey) return
    if (event.type === 'pointerdown' || event.type === 'click') return
  }
  event.preventDefault()
  event.stopImmediatePropagation()
}

const blocked = ['keydown', 'keyup', 'keypress', 'wheel', 'touchmove', 'drop', 'contextmenu', 'pointerdown', 'click']
onMounted(() => {
  for (const name of blocked) window.addEventListener(name, block, { capture: true, passive: false })
  stop = connection.monitorServer((lost) => {
    offline.value = lost
  })
})

watch(offline, (lost) => {
  if (lost) panel.value?.showModal()
  else {
    panel.value?.close()
    confirming.value = false
    error.value = ''
  }
}, { flush: 'post' })

onBeforeUnmount(() => {
  stop?.()
  panel.value?.close()
  for (const name of blocked) window.removeEventListener(name, block, true)
})
</script>

<template>
  <Teleport to="body">
    <dialog
      ref="panel"
      class="m-auto w-[min(360px,90vw)] rounded-panel border border-line-strong bg-default px-6 py-8 text-center text-strong outline-none backdrop:bg-black/30 backdrop:backdrop-blur-[6px]"
      aria-labelledby="lost-title"
      aria-describedby="lost-status"
      @keydown.stop
      @keyup.stop
      @keypress.stop
      @click.stop
      @pointerdown.stop
      @cancel.prevent
    >
      <template v-if="offline">
        <AppMascot
          repair
          class="mx-auto"
        />
        <h2
          id="lost-title"
          class="mt-5 text-base font-semibold"
        >
          {{ tt('Oops, we lost connection') }}
        </h2>
        <p
          id="lost-status"
          role="status"
          class="mt-2 flex items-center justify-center gap-2 text-xs text-muted"
        >
          <UiLoader variant="inline" />
          {{ pending ? tt('Disconnecting…') : tt('Reconnecting to the server…') }}
        </p>
        <p
          v-if="error"
          class="mt-3 text-xs text-bad"
          role="alert"
        >
          {{ error }}
        </p>
        <p
          v-if="confirming"
          class="mt-4 text-xs text-muted"
        >
          {{ tt('Disconnecting stops the local agent and signs you out on this device.') }}
        </p>
        <div
          v-if="account.desktop || web"
          class="mt-5 flex justify-center gap-2"
        >
          <UiButton
            v-if="confirming"
            size="md"
            :disabled="pending"
            @click="confirming = false; error = ''"
          >
            {{ tt('Cancel') }}
          </UiButton>
          <UiButton
            size="md"
            :tone="confirming ? 'danger' : 'default'"
            :disabled="pending"
            @click="disconnect"
          >
            {{ confirming ? tt('Disconnect') : tt('Disconnect from server') }}
          </UiButton>
        </div>
      </template>
    </dialog>
  </Teleport>
</template>
