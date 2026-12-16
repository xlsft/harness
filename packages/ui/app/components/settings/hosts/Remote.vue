<script setup lang="ts">
import { useRemoteSettings } from '~/composables/hosts/useRemoteSettings'
import type { ChatKind } from '~/lib/remote/types'

const {
  remoteChat, allowed, policyOff, chatPolicyOff, error, methods, defaults, saved, saving,
  agentHosts, machineOptions, hostOptions, folderOptions, modeOptions
} = useRemoteSettings()
const { directory, links, bot, botForm, editor, chat, pending: botPending, saved: botSaved } = remoteChat

const PROVIDER_NAMES: Record<ChatKind, string> = { slack: 'Slack', telegram: 'Telegram' }
const providers = computed(() => (Object.keys(PROVIDER_NAMES) as ChatKind[]).map(kind => ({
  kind,
  configured: directory.value.providers.includes(kind),
  identities: directory.value.identities.filter(identity => identity.provider === kind)
})))
// Admins set the organization's apps up here too: the button opens Chat apps.
const access = useAccess()
const modal = useSettingsModal()
const canSetUp = computed(() => access.can('policy.write'))
onMounted(() => access.load())

// The provider row's line: whether the organization's app is there to link to.
function about(p: ChatKind, configured: boolean) {
  const { telegramBot } = directory.value
  if (configured) {
    if (p === 'slack') return tt('Your organization\'s Slack app')
    return telegramBot ? tt('Your organization\'s bot @{0}', [telegramBot]) : tt('Your organization\'s bot')
  }
  if (p === 'telegram' && editor.value.allowed) return tt('Not connected on this server; your own bot works without it')
  return canSetUp.value ? tt('Not connected on this server yet') : tt('Not connected on this server. An admin connects it under Chat apps.')
}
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
      :model-value="allowed"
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
        v-for="({ kind: p, configured, identities }, pi) in providers"
        :key="p"
        class="flex flex-col"
        :class="{ 'border-t border-default': pi > 0 }"
      >
        <div class="flex items-center gap-3 px-3 py-2.5">
          <UiMonogram
            :text="p"
            :dim="!configured && !(p === 'telegram' && bot)"
          />
          <span class="flex min-w-0 flex-1 flex-col gap-0.5">
            <span class="flex items-center gap-2 text-[12.5px] text-strong">
              {{ PROVIDER_NAMES[p] }}
              <span
                v-if="identities.length"
                class="text-[11px] text-ok"
              >{{ tt('linked') }}</span>
            </span>
            <span class="truncate text-[11.5px] text-muted">{{ about(p, configured) }}</span>
          </span>
          <UiButton
            v-if="configured"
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
            {{ configured ? tt('Settings') : tt('Set up') }}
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
          v-for="i in identities"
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
              :disabled="!!botPending"
              @click="chat.remove"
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
            :pending="botPending"
            :saved="botSaved"
            :aria-label="tt('Your own Telegram bot')"
            class="border-t border-default px-3 py-3 pl-[52px]"
            @cancel="editor.open = false"
            @submit="chat.save"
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
          <UiSettingsSelect
            v-if="agentHosts.length"
            v-model="defaults.agentHostId"
            :label="tt('Always-on machine')"
            :options="hostOptions"
            wide
          />
          <UiField
            v-if="defaults.agentHostId"
            v-model="defaults.repositoryKey"
            autocomplete="off"
            :label="tt('Repository')"
            :placeholder="tt('host/owner/name, e.g. github.com/acme/widgets')"
          />
          <template v-else>
            <UiSettingsSelect
              v-model="defaults.deviceId"
              :label="tt('Machine')"
              :options="machineOptions"
              wide
            />
            <UiSettingsSelect
              v-model="defaults.folder"
              :label="tt('Folder')"
              :options="folderOptions"
              :disabled="!defaults.deviceId"
              wide
            />
          </template>
          <UiSettingsSelect
            v-model="defaults.mode"
            :label="tt('Mode')"
            :options="modeOptions"
            wide
          />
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
              :disabled="saving"
            >
              {{ tt('Save') }}
            </UiButton>
          </div>
        </form>
      </template>
    </template>
  </UiSettingsSection>
</template>
