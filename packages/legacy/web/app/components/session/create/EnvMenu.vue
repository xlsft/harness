<script setup lang="ts">
import { computed, onScopeDispose, ref } from 'vue'
import { InstanceState, type Instance } from '~/gen/harness/cloud/v1/cloud_pb'
import { cloudHostId } from '~/lib/ssh'
import { useCloudStore } from '~/stores/cloud.store'
import type { SshHost } from '~/gen/harness/agent/v1/ssh_hosts_pb'

const emit = defineEmits<{ close: [], cloud: [instance: Instance], ssh: [host: SshHost] }>()
const ssh = useSshStore()
const cloud = useCloudStore()
const query = ref<string>('')
const machines = computed<Instance[]>(() => cloud.instances.filter(item =>
  item.canUse && `${item.name} ${browserLabel(item)}.harness.host`.toLowerCase().includes(query.value.trim().toLowerCase())
))
onScopeDispose(cloud.start())
const shown = computed<SshHost[]>(() => ssh.hosts.filter(h => `${h.name} ${h.destination}`.toLowerCase().includes(query.value.trim().toLowerCase())))
const local = computed<boolean>(() => !ssh.host)

function browserLabel(item: Instance) {
  const name = item.name.toLowerCase()
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name) ? name : item.id
}

async function loadHosts() {
  try {
    await ssh.list()
  } catch {
    // Other environments remain available when the local directory is offline.
    return
  }
}

void loadHosts()

function openSettings() {
  emit('close')
  void navigateTo({ path: '/', query: { settings: 'ssh' } })
}

function pickSsh(host: SshHost) {
  if (ssh.host?.hostId !== host.id) return emit('ssh', host)
  emit('close')
}

function pickCloud(item: Instance) {
  if (ssh.host?.hostId !== cloudHostId(item.id)) emit('cloud', item)
  emit('close')
}

function pickLocal() {
  if (ssh.host) ssh.leave()
  else emit('close')
}
</script>

<template>
  <UiInput
    v-model="query"
    variant="menu"
    icon="search"
    size="regular"
    :placeholder="tt('Search environments')"
    :aria-label="tt('Search environments')"
  />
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
  <div class="my-1 h-px bg-line-strong" />
  <div class="px-2.5 pt-[5px] pb-0.5 text-[11px] text-muted">
    {{ tt('SSH') }}
  </div>
  <UiMenuItem
    v-for="h in shown"
    :key="h.id"
    role="menuitemradio"
    :checked="ssh.host?.hostId === h.id"
    :highlight="ssh.host?.hostId === h.id"
    icon="terminal"
    @click="pickSsh(h)"
  >
    <span class="min-w-0 truncate">{{ h.name || h.destination }}</span>
  </UiMenuItem>
  <UiMenuItem
    icon="plus"
    @click="openSettings"
  >
    {{ tt('Add an SSH host…') }}
  </UiMenuItem>
  <div class="my-1 h-px bg-line-strong" />
  <div class="px-2.5 pt-[5px] pb-0.5 text-[11px] text-muted">
    {{ tt('Cloud machines') }}
  </div>
  <UiMenuItem
    v-if="cloud.error"
    :description="cloud.error"
    @click="cloud.retry()"
  >
    {{ tt('Retry') }}
  </UiMenuItem>
  <p
    v-else-if="!cloud.connected"
    role="status"
    class="px-2.5 py-1.5 text-xs text-muted"
  >
    {{ tt('Loading…') }}
  </p>
  <p
    v-else-if="!machines.length"
    class="px-2.5 py-1.5 text-xs text-muted"
  >
    {{ query.trim() ? tt('No matches') : tt('No instances yet.') }}
  </p>
  <UiMenuItem
    v-for="item in machines"
    :key="item.id"
    role="menuitemradio"
    :checked="ssh.host?.hostId === cloudHostId(item.id)"
    :highlight="ssh.host?.hostId === cloudHostId(item.id)"
    :disabled="item.state !== InstanceState.RUNNING"
    :description="item.state === InstanceState.RUNNING ? tt('Agent browser · {0}.harness.host:port', [browserLabel(item)]) : tt('Unavailable')"
    icon="server"
    @click="pickCloud(item)"
  >
    {{ item.name }}
  </UiMenuItem>
</template>
