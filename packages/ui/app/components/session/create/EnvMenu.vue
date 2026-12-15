<script setup lang="ts">
// Environment picker of the new-session screen. A session runs on the client this window talks to: this computer, or a saved SSH
// host, which moves the whole window there. Or on an always-on host from the server's list (docs/design/hosts.md), which makes
// a checkout of its own: a host that can't take the work says why, and an offline one still takes it and the work waits.
// Or in the cloud (docs/design/cloud-sessions.md), when a runner is there for this user: the server picks the runner.
import type { SshHostVM } from '~/lib/ssh'
import { CLOUD_HOST, hostLoadText, type HostView } from '~/lib/hosts/types'

// remote: offers "Another machine…", a session started on one of the user's other machines (docs/design/chat.md).
const props = defineProps<{ agentHosts?: HostView[], current?: string, remote?: boolean }>()
const emit = defineEmits<{ close: [], pick: [hostId: string], remote: [] }>()
const store = useSessionStore()
const query = ref('')
const hosts = ref<SshHostVM[]>([])
const connecting = ref<SshHostVM | null>(null)
const shown = computed(() => hosts.value.filter(h => `${h.name} ${h.destination}`.toLowerCase().includes(query.value.trim().toLowerCase())))
const shownAgentHosts = computed(() => {
  const q = query.value.trim().toLowerCase()
  return (props.agentHosts ?? []).filter(h => h.scope !== 'cloud' && (!q || `${h.name} ${h.groupName}`.toLowerCase().includes(q)))
})
// Cloud: offered when a runner is there for this user; unavailable, with the reason, when none of them can take it.
const runners = computed(() => (props.agentHosts ?? []).filter(h => h.scope === 'cloud'))
const cloudReason = computed(() => runners.value.some(h => !h.unavailableReason) ? '' : runners.value[0]?.unavailableReason ?? '')
const showCloud = computed(() => runners.value.length > 0 && (!query.value.trim() || tt('Cloud').toLowerCase().includes(query.value.trim().toLowerCase())))
const local = computed(() => !store.sshHost && !props.current)

onMounted(async () => {
  hosts.value = await store.sshApi?.list().catch(() => []) ?? []
})

function openSettings() {
  emit('close')
  void navigateTo({ path: '/', query: { settings: 'ssh' } })
}

function pickAgentHost(id: string) {
  emit('pick', id)
  emit('close')
}

function startRemote() {
  emit('remote')
  emit('close')
}

function pickLocal() {
  emit('pick', '')
  if (store.sshHost) store.leaveSshHost()
  else emit('close')
}
</script>

<template>
  <div
    role="menu"
    :aria-label="tt('Environment')"
    class="w-[300px] max-w-[calc(100vw-32px)] border border-accented bg-hover text-[12.5px]"
  >
    <label class="flex items-center gap-2 border-b border-default px-2.5 py-1.5 text-muted">
      <UiIcon
        name="search"
        :size="13"
      />
      <input
        v-model="query"
        :placeholder="tt('Search environments')"
        class="min-w-0 flex-1 bg-transparent text-strong outline-none placeholder:text-muted"
      >
    </label>
    <div class="px-2.5 pt-[5px] pb-0.5 text-[11px] text-muted">
      {{ tt('Local') }}
    </div>
    <UiMenuItem
      role="menuitemradio"
      :checked="local"
      :highlight="local"
      icon="monitor"
      @click="pickLocal"
    >
      {{ tt('This computer') }}
    </UiMenuItem>
    <UiMenuItem
      v-if="remote"
      data-remote-start
      icon="phone"
      :value="tt('one of yours, online')"
      value-class="shrink-0 text-[11px] text-muted"
      @click="startRemote"
    >
      {{ tt('Another machine…') }}
    </UiMenuItem>
    <template v-if="showCloud">
      <div class="my-1 h-px bg-line" />
      <UiMenuItem
        role="menuitemradio"
        :checked="current === CLOUD_HOST"
        :highlight="current === CLOUD_HOST"
        :disabled="!!cloudReason"
        :title="cloudReason || undefined"
        icon="globe"
        :value="cloudReason ? tt('unavailable') : tt('a fresh machine for each session')"
        value-class="shrink-0 text-[11px] text-muted"
        @click="!cloudReason && pickAgentHost(CLOUD_HOST)"
      >
        <span class="min-w-0 truncate">{{ tt('Cloud') }}</span>
      </UiMenuItem>
    </template>
    <template v-if="shownAgentHosts.length">
      <div class="my-1 h-px bg-line-strong" />
      <div class="px-2.5 pt-[5px] pb-0.5 text-[11px] text-muted">
        {{ tt('Always-on machines') }}
      </div>
      <UiMenuItem
        v-for="h in shownAgentHosts"
        :key="h.id"
        role="menuitemradio"
        :checked="current === h.id"
        :highlight="current === h.id"
        :disabled="!!h.unavailableReason"
        :title="h.unavailableReason || undefined"
        icon="box"
        :value="h.unavailableReason ? tt('unavailable') : hostLoadText(h)"
        value-class="shrink-0 text-[11px] text-muted"
        @click="!h.unavailableReason && pickAgentHost(h.id)"
      >
        <span class="min-w-0 truncate">{{ h.name }}<template v-if="h.groupName"> · {{ h.groupName }}</template></span>
      </UiMenuItem>
    </template>
    <div class="my-1 h-px bg-line-strong" />
    <div class="px-2.5 pt-[5px] pb-0.5 text-[11px] text-muted">
      {{ tt('SSH') }}
    </div>
    <UiMenuItem
      v-for="h in shown"
      :key="h.id"
      role="menuitemradio"
      :checked="store.sshHost?.hostId === h.id"
      :highlight="store.sshHost?.hostId === h.id"
      icon="terminal"
      @click="store.sshHost?.hostId === h.id ? emit('close') : connecting = h"
    >
      <span class="min-w-0 truncate">{{ h.name || h.destination }}</span>
    </UiMenuItem>
    <UiMenuItem
      icon="plus"
      @click="openSettings"
    >
      {{ tt('Add an SSH host…') }}
    </UiMenuItem>
    <SshConnectModal
      v-if="connecting"
      :host="connecting"
      @close="connecting = null"
    />
  </div>
</template>
