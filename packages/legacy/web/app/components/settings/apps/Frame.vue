<script setup lang="ts">
import { create } from '@bufbuild/protobuf'
import { ConnectTelegramRequestSchema, type ConnectTelegramRequest, type ChatApp } from '~/gen/harness/apps/v1/apps_pb'
import { resolveTelegramError, validateTelegram } from '~/lib/settings/telegram'

const store = useChatAppsStore()
const request = ref<ConnectTelegramRequest>(create(ConnectTelegramRequestSchema))
const state = ref<{
  adding?: boolean
  query?: string
  telegram?: boolean
  selected?: string
  removing?: boolean
  confirmation?: string
  telegramGroups?: string
  replace?: boolean
  busy?: boolean
  error?: string
}>({})

const selected = computed(() => store.catalog?.apps.find(app => app.id === state.value.selected))
const local = computed(() => store.catalog?.localAvailable && !request.value.cloud)
const keepLocal = computed(() => selected.value?.cloud === false && !request.value.apiId.trim() && !request.value.apiHash.trim())
const canConnect = computed(() => {
  const { token, apiId, apiHash } = request.value
  if (!selected.value && !token.trim()) return false
  return !local.value || keepLocal.value || !!(apiId.trim() || apiHash.trim())
})

const methods = {
  edit(app: ChatApp) {
    state.value = { selected: app.id, telegramGroups: app.groupIds.join(', ') }
    request.value = create(ConnectTelegramRequestSchema, {
      cloud: app.cloud,
      userIds: [...app.userIds],
      directoryGroupIds: [...app.directoryGroupIds]
    })
  },
  close() {
    if (state.value.busy) return
    state.value = {}
    request.value = create(ConnectTelegramRequestSchema)
  },
  back() {
    if (state.value.removing) {
      state.value.removing = undefined
      state.value.confirmation = undefined
      state.value.error = undefined
    } else {
      state.value.telegram = undefined
      state.value.error = undefined
    }
  },
  async submit(replaceWebhook = false) {
    if (state.value.busy || replaceWebhook !== !!state.value.replace) return
    const app = selected.value
    const removing = state.value.removing
    if (state.value.selected && !app) return
    if (removing && (!app || state.value.confirmation !== app.username)) return
    if (!removing && !canConnect.value) return
    state.value = { ...state.value, busy: true, error: undefined }
    try {
      if (removing && app) await store.disconnect(app.id)
      else {
        const settings = create(ConnectTelegramRequestSchema, {
          ...request.value,
          token: request.value.token.trim(),
          replaceWebhook,
          cloud: !local.value,
          apiId: local.value ? request.value.apiId.trim() : '',
          apiHash: local.value ? request.value.apiHash.trim() : '',
          groupIds: state.value.telegramGroups?.split(/[\s,]+/).filter(Boolean) ?? []
        })
        const error = validateTelegram(settings)
        if (error) {
          state.value.error = error
          return
        }
        const result = app ? await store.update(app.id, settings) : await store.connect(settings)
        if (result.webhookConflict) {
          state.value = { ...state.value, busy: undefined, replace: true }
          return
        }
      }
    } catch (cause) {
      state.value.replace = undefined
      state.value.error = resolveTelegramError(cause) ?? (removing
        ? tt('Could not disconnect the bot. Try again.')
        : app ? tt('Could not save changes') : tt('Could not connect the bot. Try again.'))
      return
    } finally {
      state.value.busy = undefined
    }
    methods.close()
  }
}

await store.load()
</script>

<template>
  <UiSettingsSection
    :title="tt('Chat apps')"
    :description="tt('Chat with Harness in Telegram. Each person signs in with their own account.')"
  >
    <template #actions>
      <SettingsAddButton
        :label="tt('Add app')"
        :disabled="!store.catalog"
        @click="state.adding = true"
      />
    </template>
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
      class="set-tile m-0 p-5 text-center text-[12.5px] text-muted"
    >
      {{ tt('No chat apps connected.') }}
    </p>
    <div
      v-else
      class="set-list"
    >
      <SettingsProviderTile
        v-for="app in store.catalog.apps"
        :key="app.id"
        logo="telegram"
        :name="'@' + app.username"
        :status="tt('Connected')"
        @click="methods.edit(app)"
      >
        {{ app.userIds.length || app.directoryGroupIds.length ? tt('Users ({0}) · Groups ({1})', [app.userIds.length, app.directoryGroupIds.length]) : tt('Everyone') }}
        · {{ tt('Read-only') }} · {{ app.cloud ? tt('Cloud Bot API') : tt('Local Bot API') }}
      </SettingsProviderTile>
    </div>
    <UiModal
      v-if="state.adding && !state.telegram"
      open
      appear
      :label="tt('Add app')"
      data-settings-controls
      class="max-h-full w-[min(560px,100%)] overflow-hidden bg-default"
      @dismiss="methods.close"
    >
      <div class="dialog-head">
        <h3 class="dialog-title">
          {{ tt('Add app') }}
        </h3>
        <UiIconButton
          icon="close"
          kbd="esc"
          :label="tt('Close')"
          @click="methods.close"
        />
      </div>
      <div class="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <SettingsProviderFilter
          v-model="state.query"
          :placeholder="tt('Find an app')"
        />
        <div class="max-h-[42vh] min-h-0 flex-1 overflow-y-auto px-3 pb-2">
          <SettingsProviderEntry
            v-if="tt('Telegram').toLowerCase().includes(state.query?.trim().toLowerCase() ?? '')"
            :name="tt('Telegram')"
            logo="telegram"
            @click="state.telegram = true"
          />
          <p
            v-else
            class="p-3 text-xs text-muted"
          >
            {{ tt('Nothing matches.') }}
          </p>
        </div>
      </div>
    </UiModal>
    <SettingsAddDialog
      v-else-if="state.replace"
      key="replace-webhook"
      :title="tt('Replace the Telegram webhook?')"
      :busy="state.busy"
      @close="state.replace = undefined"
    >
      <p class="m-0 text-xs text-strong">
        {{ tt('Another service receives messages from this bot. Replacing the webhook will send new messages to Harness instead. The other service will stop receiving them.') }}
      </p>
      <template #footer>
        <UiButton
          size="md"
          :disabled="state.busy"
          @click="state.replace = undefined"
        >
          {{ tt('Cancel') }}
        </UiButton>
        <UiButton
          size="md"
          tone="danger"
          :disabled="state.busy"
          @click="methods.submit(true)"
        >
          {{ state.busy ? tt('Connecting…') : tt('Replace webhook and connect') }}
        </UiButton>
      </template>
    </SettingsAddDialog>
    <SettingsAddDialog
      v-else-if="state.telegram || selected"
      :title="state.removing ? tt('Disconnect') : selected ? '@' + selected.username : tt('Telegram')"
      :back="state.telegram || state.removing"
      :busy="state.busy"
      @close="methods.close"
      @back="methods.back"
    >
      <div class="flex flex-col gap-3 text-xs">
        <template v-if="state.removing && selected">
          <p
            role="alert"
            class="text-bad"
          >
            {{ tt('Disconnecting also removes personal bots and their Harness context.') }}
          </p>
          <label class="dialog-field">
            {{ tt('Type {0} to confirm.', [selected.username]) }}
            <UiInput
              v-model="state.confirmation"
              size="regular"
              autocomplete="off"
            />
          </label>
        </template>
        <template v-else>
          <div class="set-tile grid gap-3 p-4">
            <label class="dialog-field">
              {{ tt('Telegram bot token') }}
              <UiInput
                v-model="request.token"
                type="password"
                size="regular"
                autocomplete="off"
                :disabled="state.busy"
              />
            </label>
            <p class="set-desc">
              {{ selected ? tt('Leave blank to keep the saved token') : tt('Use a dedicated bot from @BotFather. Harness replaces its webhook and commands.') }}
            </p>
          </div>
          <UiSettingsToggle
            v-if="store.catalog?.localAvailable"
            v-model="request.cloud"
            :label="tt('Cloud Bot API')"
            :description="tt('Use Telegram’s hosted Bot API. When off, Harness uses its built-in Bot API server.')"
            :disabled="state.busy"
          />
          <p
            v-else
            class="set-desc"
          >
            {{ tt('Local Bot API is unavailable on this server. Cloud Bot API will be used.') }}
          </p>
          <div
            v-if="local"
            class="set-tile grid grid-cols-1 gap-3 p-4 sm:grid-cols-[1fr_2fr]"
          >
            <label class="dialog-field min-w-0">
              {{ tt('API ID') }}
              <UiInput
                v-model.trim="request.apiId"
                inputmode="numeric"
                autocomplete="off"
                size="regular"
                :disabled="state.busy"
              />
            </label>
            <label class="dialog-field min-w-0">
              {{ tt('API Hash') }}
              <UiInput
                v-model.trim="request.apiHash"
                type="password"
                autocomplete="off"
                size="regular"
                :disabled="state.busy"
              />
            </label>
            <p class="set-desc col-span-full">
              <template v-if="selected && !selected.cloud">
                {{ tt('Leave both fields empty to keep the saved credentials.') }}
              </template>
              {{ tt('Get credentials for this instance from') }}
              <AppExternalLink href="https://my.telegram.org/apps">
                {{ tt('my.telegram.org') }}
              </AppExternalLink>
            </p>
          </div>
          <SettingsCommonAccess
            v-model:user-ids="request.userIds"
            v-model:group-ids="request.directoryGroupIds"
            :users="store.users"
            :groups="store.groups"
            :description="tt('Leave both fields empty to allow all signed-in users.')"
            :disabled="state.busy"
          />
          <div class="set-tile grid gap-3 p-4">
            <label class="dialog-field">
              {{ tt('Allowed Telegram group IDs') }}
              <UiInput
                v-model="state.telegramGroups"
                size="regular"
                :disabled="state.busy"
              />
            </label>
            <p class="set-desc">
              {{ tt('Separate IDs with commas. Leave blank to allow all chats. Restricting groups disables inline answers.') }}
            </p>
          </div>
          <SettingsAppsInvite
            v-if="selected"
            :username="selected.username"
          />
        </template>
      </div>
      <template #footer>
        <UiNotice
          v-if="state.error"
          variant="error"
          appearance="outline"
          class="basis-full"
        >
          {{ state.error }}
        </UiNotice>
        <UiButton
          v-if="selected && !state.removing"
          size="md"
          tone="danger"
          class="mr-auto"
          :disabled="state.busy"
          @click="state.removing = true; state.error = undefined"
        >
          {{ tt('Disconnect') }}
        </UiButton>
        <UiButton
          size="md"
          :disabled="state.busy"
          @click="state.removing ? methods.back() : methods.close()"
        >
          {{ tt('Cancel') }}
        </UiButton>
        <UiButton
          v-if="state.removing && selected"
          size="md"
          tone="danger"
          :disabled="state.busy || state.confirmation !== selected.username"
          @click="methods.submit()"
        >
          {{ state.busy ? tt('Disconnecting…') : tt('Disconnect') }}
        </UiButton>
        <UiButton
          v-else
          size="md"
          variant="primary"
          :disabled="state.busy || !canConnect"
          @click="methods.submit()"
        >
          <template v-if="state.busy">
            {{ selected ? tt('Saving…') : tt('Connecting…') }}
          </template>
          <template v-else>
            {{ selected ? tt('Save changes') : tt('Connect') }}
          </template>
        </UiButton>
      </template>
    </SettingsAddDialog>
  </UiSettingsSection>
</template>
