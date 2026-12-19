<script setup lang="ts">
import { useRemoteSettings } from '~/composables/hosts/useRemoteSettings'
import Destination from './Destination.vue'
import ChatLink from './Link.vue'
import type { ChatKind } from '~/lib/remote/types'

const {
  remoteChat, allowed, policyOff, chatPolicyOff, error, methods, defaults, saved, saving,
  agentHosts, machines
} = useRemoteSettings()
const { directory, links, bot, botForm, editor, chat, pending: botPending, saved: botSaved } = remoteChat

const personalLink = computed(() => {
  const link = links.value.telegram
  return bot.value && link?.deepLink.includes(bot.value.botUsername) ? link : undefined
})

const PROVIDER_NAMES: Record<ChatKind, string> = { slack: 'Slack', telegram: 'Telegram' }
const providers = computed(() => (Object.keys(PROVIDER_NAMES) as ChatKind[]).map(kind => ({
  kind,
  configured: directory.value.providers.includes(kind),
  identities: directory.value.identities.filter(identity => identity.provider === kind)
})))
const access = useAccess()
const modal = useSettingsModal()
const canSetUp = computed(() => access.can('policy.write'))
onMounted(() => access.load())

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
    class="set-list [&>*]:set-tile [&>*]:overflow-hidden"
  >
    <div
      v-for="{ kind: p, configured, identities } in providers"
      :key="p"
      class="flex flex-col"
    >
      <div class="flex items-center gap-3 px-3 py-2.5">
        <UiMonogram
          icon="box"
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
          size="md"
          @click="chat.newLink(p, p === 'telegram' && !directory.telegramBot)"
        >
          {{ links[p] ? tt('New code') : tt('Link account') }}
        </UiButton>
        <UiButton
          v-if="canSetUp"
          size="md"
          @click="modal.setSection('chat')"
        >
          {{ configured ? tt('Settings') : tt('Set up') }}
        </UiButton>
      </div>

      <ChatLink
        v-if="links[p] && !(p === 'telegram' && personalLink)"
        :link="links[p]"
      />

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
          size="md"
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
            size="md"
            @click="chat.newLink('telegram', true)"
          >
            {{ tt('Create link') }}
          </UiButton>
          <UiButton
            v-if="!editor.open"
            size="md"
            @click="editor.open = true"
          >
            {{ bot ? tt('Change') : tt('Connect') }}
          </UiButton>
          <SettingsProviderRemove
            v-if="bot"
            :disabled="!!botPending"
            :target="bot.botUsername"
            :action="tt('Remove')"
            :warning="tt('This disconnects your Telegram bot.')"
            :remove="chat.remove"
          />
        </div>
        <ChatLink
          v-if="personalLink"
          :link="personalLink"
          personal
        />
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
          @cancel="chat.cancel"
          @submit="chat.save"
        />
      </template>
    </div>
  </div>

  <Destination
    v-if="!chatPolicyOff && directory.available"
    v-model="defaults"
    :machines="machines"
    :agent-hosts="agentHosts"
    :saved="saved"
    :saving="saving"
    @submit="methods.saveDefaults"
  />
</template>
