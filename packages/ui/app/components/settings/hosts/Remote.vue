<script setup lang="ts">
import { useRemoteFolders } from '~/composables/hosts/useRemoteFolders'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'
import { useRemoteChat } from '~/composables/hosts/useRemoteChat'

// Settings > Remote: whether this machine takes sessions started elsewhere (device-local, never synced), the chat
// identities linked to this account and the user's own Telegram bot (only this account sees them), and where sessions a
// chat app starts run (synced).
import type { HostView } from '~/lib/hosts/types'
import { REMOTE_MODES, type ChatKind, type MachineView } from '~/lib/remote/types'
import type { ChatDefaults } from '~~/modules/rpc/runtime/types'

const remoteStore = useRemoteStore()
const hostsStore = useHostsStore()
const preferences = usePreferencesStore()
const store = useSessionStore()

const policyOff = ref(false)
const chatPolicyOff = ref(false)
const machines = ref<MachineView[]>([])
const agentHosts = ref<HostView[]>([])
const defaults = reactive<Required<ChatDefaults>>({ deviceId: '', folder: '', mode: '', agentHostId: '', repositoryKey: '' })
const { error, run: execute } = useSettingsAction()
const { directory, links, bot, botForm, editor, chat } = useRemoteChat(run)
const saved = ref<boolean>(false)

function run(action: () => Promise<unknown>) {
  error.value = ''
  return execute(action)
}

const PROVIDER_NAMES: Record<ChatKind, string> = { slack: 'Slack', telegram: 'Telegram' }
const CHAT_KINDS: ChatKind[] = ['slack', 'telegram']
// Admins set the organization's apps up here too: the button opens Chat apps.
const access = useAccess()
const modal = useSettingsModal()
const canSetUp = computed(() => access.can('policy.write'))
onMounted(() => access.load())

// The provider row's line: whether the organization's app is there to link to.
function about(p: ChatKind) {
  const { providers, telegramBot } = directory.value
  if (providers.includes(p)) {
    if (p === 'slack') return tt('Your organization\'s Slack app')
    return telegramBot ? tt('Your organization\'s bot @{0}', [telegramBot]) : tt('Your organization\'s bot')
  }
  if (p === 'telegram' && editor.value.allowed) return tt('Not connected on this server; your own bot works without it')
  return canSetUp.value ? tt('Not connected on this server yet') : tt('Not connected on this server. An admin connects it under Chat apps.')
}

async function load() {
  if (!remoteStore.connected) return
  await run(async () => {
    await store.refreshDeviceSettings()
    const prefs = await preferences.read().catch(() => undefined)
    policyOff.value = prefs?.managedPolicy?.remoteStartsDisabled ?? false
    chatPolicyOff.value = prefs?.managedPolicy?.chatAppsDisabled ?? false
    if (prefs?.chatDefaults) Object.assign(defaults, { agentHostId: '', repositoryKey: '', ...prefs.chatDefaults })
    await chat.load()
    machines.value = await remoteStore.machines().catch(() => [])
    agentHosts.value = await hostsStore.list().catch(() => [])
  })
}

const methods = {
  setAllow(allowRemoteStarts: boolean) {
    return run(() => store.updateDeviceSettings({ allowRemoteStarts }))
  },
  async saveDefaults() {
    saved.value = false
    const repositoryKey = defaults.agentHostId ? defaults.repositoryKey.trim() : ''
    saved.value = await run(() => preferences.update({ chatDefaults: { ...defaults, repositoryKey } }))
  }
}

const machine = computed(() => machines.value.find(m => m.deviceId === defaults.deviceId))
const listing = useRemoteFolders(() => machine.value?.online && machine.value.remoteStarts ? machine.value.hostId : undefined)
const machineOptions = computed(() => [{ value: '', label: tt('The most recently seen machine that takes remote starts') }, ...machines.value.filter(m => m.remoteStarts || m.daemon).map(m => ({ value: m.deviceId, label: m.name || tt('Unnamed machine'), hint: m.online ? '' : tt('offline') }))])
const hostOptions = computed(() => [{ value: '', label: tt('None: one of my machines') }, ...agentHosts.value.map(h => ({ value: h.id, label: h.name, hint: h.unavailableReason || (h.online ? '' : tt('offline')) }))])
const folderOptions = computed(() => {
  const { folders } = listing.value
  const opts = [{ value: '', label: tt('Its most recent folder') }, ...folders.map(f => ({ value: f.path, label: f.name || f.path, hint: f.path }))]
  if (defaults.folder && !folders.some(f => f.path === defaults.folder)) opts.push({ value: defaults.folder, label: defaults.folder, hint: '' })
  return opts
})
const modeOptions = [{ value: '', label: tt('Default') }, ...REMOTE_MODES.filter(m => m !== 'default').map(m => ({ value: m, label: m }))]

onMounted(load)
</script>

<template>
  <UiSettingsSection
    :title="tt('Remote starts')"
    :description="tt('Start sessions on this machine from your phone or a chat app. Only you can, and only in folders you have worked in here.')"
  >
    <UiNotice
      v-if="error"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ error }}
    </UiNotice>

    <UiSettingsToggle
      :label="tt('Allow remote starts')"
      :description="policyOff ? tt('Your organization\'s policy turned remote starts off.') : tt('This machine only: the setting stays here and is never synced. Sessions start in one of its recent folders.')"
      :model-value="store.deviceSettings.allowRemoteStarts && !policyOff"
      :disabled="policyOff"
      @update:model-value="methods.setAllow"
    />

    <h3 class="mt-6 mb-1 text-[13px] font-semibold text-strong">
      {{ tt('Chat apps') }}
    </h3>
    <p class="m-0 mb-3 text-[12px] text-muted">
      {{ chatPolicyOff ? tt('Your organization\'s policy turned chat apps off.') : tt('Mention the Slack app or write to the Telegram bot, and a session starts on your machine. Only you see these links.') }}
    </p>
    <div
      v-if="!chatPolicyOff"
      class="overflow-hidden border border-default"
    >
      <div
        v-for="(p, pi) in CHAT_KINDS"
        :key="p"
        class="flex flex-col"
        :class="{ 'border-t border-default': pi > 0 }"
      >
        <div class="flex items-center gap-3 px-3 py-2.5">
          <UiMonogram
            :text="p"
            :dim="!directory.providers.includes(p) && !(p === 'telegram' && bot)"
          />
          <span class="flex min-w-0 flex-1 flex-col gap-0.5">
            <span class="flex items-center gap-2 text-[12.5px] text-strong">
              {{ PROVIDER_NAMES[p] }}
              <span
                v-if="directory.identities.some(i => i.provider === p)"
                class="text-[11px] text-ok"
              >{{ tt('linked') }}</span>
            </span>
            <span class="truncate text-[11.5px] text-muted">{{ about(p) }}</span>
          </span>
          <UiButton
            v-if="directory.providers.includes(p)"
            size="sm"
            @click="chat.newLink(p, p === 'telegram' && !directory.telegramBot)"
          >
            {{ links[p] ? tt('New code') : tt('Link account') }}
          </UiButton>
          <UiButton
            v-if="canSetUp"
            size="sm"
            @click="modal.setSection('chat')"
          >
            {{ directory.providers.includes(p) ? tt('Settings') : tt('Set up') }}
          </UiButton>
        </div>

        <div
          v-if="links[p] && !(p === 'telegram' && bot && links.telegram?.deepLink?.includes(bot.botUsername))"
          class="border-t border-default py-2.5 pr-3 pl-[52px] text-[11.5px] text-muted"
        >
          <template v-if="links[p]!.deepLink">
            {{ tt('Open this link within 15 minutes, or send the bot:') }}
            <a
              :href="links[p]!.deepLink"
              target="_blank"
              rel="noopener noreferrer"
              class="text-accent underline"
            >{{ links[p]!.deepLink }}</a>
            <code class="text-strong">/start {{ links[p]!.code }}</code>
          </template>
          <template v-else>
            {{ tt('Send this to the app within 15 minutes:') }} <code class="text-strong">link {{ links[p]!.code }}</code>
          </template>
        </div>

        <div
          v-for="i in directory.identities.filter(x => x.provider === p)"
          :key="`${i.provider}/${i.teamId}/${i.externalUserId}`"
          class="flex items-center gap-3 border-t border-default py-2.5 pr-3 pl-[52px]"
        >
          <span class="flex min-w-0 flex-1 flex-col gap-0.5">
            <span class="text-[12.5px] text-strong">{{ i.displayName || i.externalUserId }}</span>
            <span class="truncate text-[11.5px] text-muted">{{ i.linkedVia === 'directory' ? tt('Linked by your directory email') : tt('Linked with a code') }}</span>
          </span>
          <UiButton
            size="sm"
            tone="danger"
            @click="chat.unlink(i)"
          >
            {{ tt('Unlink') }}
          </UiButton>
        </div>

        <template v-if="p === 'telegram' && editor.allowed">
          <div class="flex items-center gap-3 border-t border-default py-2.5 pr-3 pl-[52px]">
            <span class="flex min-w-0 flex-1 flex-col gap-0.5">
              <span class="flex items-center gap-2 text-[12.5px] text-strong">
                {{ bot ? `@${bot.botUsername}` : tt('Your own bot') }}
                <span
                  v-if="bot && !bot.enabled"
                  class="text-[11px] text-dimmed"
                >{{ tt('off') }}</span>
              </span>
              <span
                class="truncate text-[11.5px]"
                :class="bot?.lastError ? 'text-bad' : 'text-muted'"
              >
                <template v-if="bot?.lastError">{{ bot.lastError }}</template>
                <template v-else-if="bot">{{ tt('Updates by {0}; last update {1}', [bot.activeDelivery === 'webhook' ? tt('webhook') : tt('polling'), bot.lastEventAt ? new Date(bot.lastEventAt).toLocaleString() : tt('none yet')]) }}</template>
                <template v-else>{{ tt('Optional: a bot only you use, next to your organization\'s. Create it with @BotFather.') }}</template>
              </span>
            </span>
            <UiButton
              v-if="bot"
              size="sm"
              @click="chat.newLink('telegram', true)"
            >
              {{ tt('Create link') }}
            </UiButton>
            <UiButton
              v-if="!editor.open"
              size="sm"
              @click="editor.open = true"
            >
              {{ bot ? tt('Change') : tt('Connect') }}
            </UiButton>
            <UiButton
              v-if="bot"
              size="sm"
              tone="danger"
              :disabled="!!editor.pending"
              @click="chat.updateBot('remove')"
            >
              {{ tt('Remove') }}
            </UiButton>
          </div>
          <div
            v-if="bot && links.telegram?.deepLink?.includes(bot.botUsername)"
            class="border-t border-default py-2.5 pr-3 pl-[52px] text-[11.5px] text-muted"
          >
            {{ tt('Open this link within 15 minutes:') }}
            <a
              :href="links.telegram.deepLink"
              target="_blank"
              rel="noopener noreferrer"
              class="text-accent underline"
            >{{ links.telegram.deepLink }}</a>
          </div>
          <SettingsChatBotForm
            v-if="editor.open"
            v-model="botForm"
            provider="telegram"
            personal
            :configured="!!bot"
            :pending="editor.pending"
            :saved="editor.saved"
            :aria-label="tt('Your own Telegram bot')"
            class="border-t border-default px-3 py-3 pl-[52px]"
            @cancel="editor.open = false"
            @submit="chat.updateBot('save')"
          />
        </template>
      </div>
    </div>

    <template v-if="!chatPolicyOff">
      <template v-if="directory.available">
        <h3 class="mt-5 mb-1 text-[12.5px] text-strong">
          {{ tt('Where chat sessions run') }}
        </h3>
        <form
          class="flex flex-col gap-2"
          @submit.prevent="methods.saveDefaults"
        >
          <label
            v-if="agentHosts.length"
            class="flex flex-col gap-1 text-[12px]"
          >
            <span class="text-muted">{{ tt('Always-on machine') }}</span>
            <UiSelect
              v-model="defaults.agentHostId"
              :options="hostOptions"
              :aria-label="tt('Always-on machine')"
            />
          </label>
          <label
            v-if="defaults.agentHostId"
            class="flex flex-col gap-1 text-[12px]"
          >
            <span class="text-muted">{{ tt('Repository') }}</span>
            <UiInput
              v-model="defaults.repositoryKey"
              autocomplete="off"
              :aria-label="tt('Repository')"
              :placeholder="tt('host/owner/name, e.g. github.com/acme/widgets')"
            />
          </label>
          <template v-else>
            <label class="flex flex-col gap-1 text-[12px]">
              <span class="text-muted">{{ tt('Machine') }}</span>
              <UiSelect
                v-model="defaults.deviceId"
                :options="machineOptions"
                :aria-label="tt('Machine')"
              />
            </label>
            <label class="flex flex-col gap-1 text-[12px]">
              <span class="text-muted">{{ tt('Folder') }}</span>
              <UiSelect
                v-model="defaults.folder"
                :options="folderOptions"
                :disabled="!defaults.deviceId"
                :aria-label="tt('Folder')"
              />
            </label>
          </template>
          <label class="flex flex-col gap-1 text-[12px]">
            <span class="text-muted">{{ tt('Mode') }}</span>
            <UiSelect
              v-model="defaults.mode"
              :options="modeOptions"
              :aria-label="tt('Mode')"
            />
          </label>
          <div class="flex items-center justify-end gap-3">
            <span
              v-if="saved"
              role="status"
              class="text-[12px] text-ok"
            >{{ tt('Saved') }}</span>
            <UiButton
              size="md"
              variant="primary"
              type="submit"
            >
              {{ tt('Save') }}
            </UiButton>
          </div>
        </form>
      </template>
    </template>
  </UiSettingsSection>
</template>
