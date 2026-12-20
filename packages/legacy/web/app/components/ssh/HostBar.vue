<script setup lang="ts">
import { cloudInstanceId } from '~/lib/ssh'
// This window runs on an SSH host: says so, and offers the way back. Also says when the connection dropped: then nothing here
// answers, and the choice is to connect again or go back to this computer.
const connecting = ref<boolean>(false)
const ssh = useSshStore()
const host = computed(() => ssh.host)
const cloud = computed(() => cloudInstanceId(host.value?.hostId))
const title = computed<string>(() => {
  if (!host.value) return ''
  if (ssh.lost) return tt('The connection to {0} was lost.', [host.value.name])
  return cloud.value ? tt('Running on {0}', [host.value.name]) : tt('Running on {0} over SSH', [host.value.name])
})
</script>

<template>
  <div
    v-if="host"
    class="fixed right-3 bottom-3 z-30 flex h-8 max-w-[min(520px,calc(100vw-24px))] items-center gap-2 rounded-box border border-line-strong bg-raised px-3 text-[12px]"
    :class="ssh.lost ? 'text-bad' : 'text-muted'"
    :role="ssh.lost ? 'alert' : 'status'"
  >
    <UiIcon
      :name="cloud ? 'server' : 'terminal'"
      :size="13"
    />
    <span class="min-w-0 flex-1 truncate">{{ title }}</span>
    <UiButton
      v-if="ssh.lost"
      @click="connecting = true"
    >
      {{ tt('Connect again') }}
    </UiButton>
    <UiButton @click="ssh.leave()">
      {{ tt('Back to this computer') }}
    </UiButton>
  </div>
  <SshConnectModal
    v-if="host && connecting"
    :key="host.hostId"
    :host="host"
    @close="connecting = false"
  />
</template>
