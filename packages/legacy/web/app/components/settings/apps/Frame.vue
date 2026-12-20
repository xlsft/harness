<script setup lang="ts">
import { create } from '@bufbuild/protobuf'
import { ConnectTelegramRequestSchema, type ConnectTelegramRequest, type ChatApp } from '~/gen/harness/apps/v1/apps_pb'

const store = useChatAppsStore()
const request = ref<ConnectTelegramRequest>(create(ConnectTelegramRequestSchema))
const state = ref<{
  adding?: boolean
  telegram?: boolean
  removing?: ChatApp
  confirmation?: string
  groups?: string
  replace?: boolean
  busy?: boolean
  error?: string
}>({})

const methods = {
  close() {
    if (state.value.busy) return
    state.value = {}
    request.value = create(ConnectTelegramRequestSchema)
  },
  async submit() {
    if (state.value.busy) return
    const app = state.value.removing
    if (app && state.value.confirmation !== app.username) return
    if (!app && !request.value.token.trim()) {
      state.value.error = tt('Enter the bot token.')
      return
    }
    state.value = { ...state.value, busy: true, error: undefined }
    try {
      if (app) await store.disconnect(app.id)
      else {
        request.value.groupIds = state.value.groups?.split(/[\s,]+/).filter(Boolean) ?? []
        const result = await store.connect(request.value)
        if (result.webhookConflict) {
          request.value.replaceWebhook = true
          state.value = { ...state.value, busy: undefined, replace: true }
          return
        }
      }
      state.value.busy = undefined
      methods.close()
    } catch {
      state.value.busy = undefined
      state.value.error = app ? tt('Could not disconnect the bot. Try again.') : tt('Could not connect. Check the bot token and try again.')
    }
  }
}

await store.load()
</script>

<template>
  <UiSettingsSection
    :title="tt('Chat apps')"
    :description="tt('Chat with Harness in Telegram. Each person signs in with their own account.')"
  >
    <div class="my-3 flex items-center justify-between gap-2">
      <h3 class="text-sm font-semibold text-strong">
        {{ tt('Connected apps') }}
      </h3>
      <UiButton
        size="md"
        :disabled="!store.catalog"
        @click="state.adding = true"
      >
        <UiIcon
          name="plus"
          :size="14"
        />{{ tt('Add app') }}
      </UiButton>
    </div>
    <p
      v-if="store.loading"
      role="status"
    >
      {{ tt('Loading…') }}
    </p>
    <div
      v-else-if="!store.catalog"
      role="alert"
    >
      {{ tt('Could not load chat apps.') }}
      <UiButton @click="store.load()">
        {{ tt('Retry') }}
      </UiButton>
    </div>
    <p
      v-else-if="!store.catalog.apps.length"
      class="set-desc"
    >
      {{ tt('Add Telegram to start chatting with a bot.') }}
    </p>
    <div
      v-for="app in store.catalog?.apps"
      :key="app.id"
      class="flex items-center gap-3 border-b border-line py-3"
    >
      <UiMonogram
        icon="session"
        text="T"
      />
      <div class="min-w-0 flex-1">
        <a
          class="block truncate text-sm font-medium text-strong hover:underline"
          :href="'https://t.me/' + app.username"
          target="_blank"
          rel="noopener noreferrer"
        >@{{ app.username }}</a>
        <a
          class="text-xs text-accent hover:underline"
          :href="'https://t.me/botinvite/' + app.username"
          target="_blank"
          rel="noopener noreferrer"
        >{{ tt('Invite users') }}</a>
        <p class="set-desc">
          {{ app.userIds.length ? tt('Selected users ({0})', [app.userIds.length]) : tt('Everyone') }} · {{ tt('Read-only') }} · {{ app.cloud ? tt('Cloud Bot API') : tt('Local Bot API') }}
        </p>
      </div>
      <UiButton
        class="text-bad"
        @click="state.removing = app"
      >
        {{ tt('Disconnect') }}
      </UiButton>
    </div>
    <UiModal
      v-if="state.adding || state.removing"
      open
      appear
      :label="state.removing ? tt('Disconnect') : tt('Add app')"
      class="max-h-full w-full max-w-lg overflow-y-auto bg-default"
      @dismiss="methods.close"
    >
      <div class="dialog-head">
        <h3 class="dialog-title">
          {{ state.removing ? tt('Disconnect') : tt('Add app') }}
        </h3>
        <UiIconButton
          icon="close"
          :label="tt('Close')"
          :disabled="state.busy"
          @click="methods.close"
        />
      </div>
      <div class="flex flex-col gap-4 p-5 text-sm">
        <template v-if="state.removing">
          <p
            role="alert"
            class="text-bad"
          >
            {{ tt('Disconnecting also removes personal bots and their Harness context.') }}
          </p>
          <label>{{ tt('Type {0} to confirm.', [state.removing.username]) }}<UiInput v-model="state.confirmation" /></label>
          <UiButton
            class="text-bad"
            :disabled="state.busy || state.confirmation !== state.removing.username"
            @click="methods.submit"
          >
            {{ state.busy ? tt('Disconnecting…') : tt('Disconnect') }}
          </UiButton>
        </template>
        <template v-else-if="state.telegram">
          <label class="flex flex-col gap-2">{{ tt('Telegram bot token') }}
            <UiInput
              v-model="request.token"
              type="password"
              autocomplete="off"
              :disabled="state.busy"
              @update:model-value="state.replace = undefined; request.replaceWebhook = false"
            />
          </label>
          <p class="set-desc">
            {{ tt('Use a dedicated bot from @BotFather. Harness replaces its webhook and commands.') }}
          </p>
          <label
            v-if="store.catalog?.localAvailable"
            class="flex items-center gap-2"
          >
            <input
              v-model="request.cloud"
              type="checkbox"
              :disabled="state.busy"
            >
            {{ tt('Use Cloud Bot API instead of Local Bot API') }}
          </label>
          <p
            v-else
            class="set-desc"
          >
            {{ tt('Local Bot API is unavailable on this server. Cloud Bot API will be used.') }}
          </p>
          <label class="flex flex-col gap-1">
            {{ tt('Allowed Telegram group IDs') }}
            <UiInput
              v-model="state.groups"
              :disabled="state.busy"
            />
            <span class="set-desc">{{ tt('Separate IDs with commas. Leave blank to allow all chats. Restricting groups disables inline answers.') }}</span>
          </label>
          <fieldset :disabled="state.busy">
            <legend>{{ tt('Who can use this bot?') }}</legend>
            <p class="set-desc mb-2">
              {{ tt('Leave everyone unselected to allow all signed-in users.') }}
            </p>
            <div class="max-h-56 overflow-y-auto">
              <label
                v-for="user in store.users"
                :key="user.id"
                class="flex cursor-pointer items-center gap-2 rounded px-2 py-2 hover:bg-hover"
              >
                <input
                  v-model="request.userIds"
                  type="checkbox"
                  :value="user.id"
                >
                <span
                  class="truncate"
                  :title="user.email"
                >{{ user.name }} · {{ user.email }}</span>
              </label>
            </div>
          </fieldset>
          <p
            v-if="state.replace"
            class="text-bad"
            role="alert"
          >
            {{ tt('This bot already sends updates elsewhere. Replacing its webhook will stop that integration.') }}
          </p>
          <UiButton
            :disabled="state.busy"
            @click="methods.submit"
          >
            <template v-if="state.busy">
              {{ tt('Connecting…') }}
            </template>
            <template v-else-if="state.replace">
              {{ tt('Replace webhook and connect') }}
            </template>
            <template v-else>
              {{ tt('Connect') }}
            </template>
          </UiButton>
        </template>
        <button
          v-else
          type="button"
          class="flex items-center gap-3 rounded border border-line p-3 hover:bg-hover focus-visible:outline active:bg-hover"
          @click="state.telegram = true"
        >
          <UiMonogram
            icon="session"
            text="T"
          /> {{ tt('Telegram') }}
        </button>
        <p
          v-if="state.error"
          role="alert"
          class="text-bad"
        >
          {{ state.error }}
        </p>
      </div>
    </UiModal>
  </UiSettingsSection>
</template>
