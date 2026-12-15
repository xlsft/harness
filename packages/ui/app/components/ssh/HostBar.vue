<script setup lang="ts">
// This window runs on an SSH host: says so, and offers the way back. Also says when the connection dropped: then nothing here
// answers, and the choice is to connect again or go back to this computer.
const store = useSessionStore()
const ssh = useSshStore()
const host = computed(() => ssh.host)
let poll: ReturnType<typeof setInterval> | undefined

onMounted(() => {
  poll = setInterval(() => ssh.checkConnection(), 5000)
})
onBeforeUnmount(() => clearInterval(poll))
</script>

<template>
  <div
    v-if="host"
    class="fixed right-3 bottom-3 z-30 flex h-8 max-w-[min(520px,calc(100vw-24px))] items-center gap-2 rounded-box border border-line-strong bg-raised px-3 text-[12px]"
    :class="ssh.lost ? 'text-bad' : 'text-muted'"
    :role="ssh.lost ? 'alert' : 'status'"
  >
    <UiIcon
      name="terminal"
      :size="13"
    />
    <span class="min-w-0 flex-1 truncate">{{ ssh.lost ? tt('The connection to {0} was lost.', [host.name]) : tt('Running on {0} over SSH', [host.name]) }}</span>
    <UiButton
      v-if="ssh.lost"
      @click="store.reconnectSshHost()"
    >
      {{ tt('Connect again') }}
    </UiButton>
    <UiButton @click="ssh.leave()">
      {{ tt('Back to this computer') }}
    </UiButton>
  </div>
</template>
