<script setup lang="ts">
import type { MenuOption } from '~/lib/menu'
import { useWebExtensionsStore } from '~/stores/webExtensions.store'
import { sessionOptions } from '~/lib/session/options'
import { ALL_EFFORTS, harnessEffortLevels, startEffort } from '~/utils/composer'
import { textOf } from '~/lib/session/reducer'
import { useWebChatStore } from '~/stores/webChat.store'

const chat = useWebChatStore()
const extensions = useWebExtensionsStore()
const commands = computed<MenuOption[]>(() => [
  { key: 'artifact', label: '/artifact', detail: tt('Create an artifact') },
  ...extensions.items.map(skill => ({
    key: skill.id, label: '/' + skill.key, detail: tt('Skill'),
    run() {
      chat.skill(skill)
      chat.edit({ draft: '' })
    }
  }))
])
if (!extensions.loading && !extensions.items.length) void extensions.load()
const busy = computed<boolean>(() => !!(chat.active?.turn || chat.active?.saving || chat.state.reading || chat.active?.queue?.length))
const settings = useSettingsModal()
const thread = computed(() => chat.active)
const welcome = computed<boolean>(() => !thread.value?.messages.length && !thread.value?.saved && !chat.state.reading && !(thread.value?.error || chat.state.error))
const model = computed(() => chat.catalog?.models.find(item => item.id === thread.value?.model))
const effort = computed(() => {
  const caps = model.value?.capabilities
  const levels = ALL_EFFORTS.filter(level => caps?.effort.includes(sessionOptions.effort[level]))
  const recommended = levels.find(level => sessionOptions.effort[level] === caps?.defaultEffort)
  const own = levels.find(level => sessionOptions.effort[level] === thread.value?.effort)
  return { levels: harnessEffortLevels(levels), recommended, value: startEffort({ levels, recommended, own }) }
})
function pickEffort(id: string) {
  const level = ALL_EFFORTS.find(item => item === id)
  if (level) chat.edit({ effort: sessionOptions.effort[level] })
}
</script>

<template>
  <SessionFrame
    v-if="chat.current"
    :key="chat.current.meta.id"
    :session="chat.current"
    source="chat"
    :center="welcome"
  >
    <template #header>
      <SessionTitle
        v-if="thread?.saved?.info?.title"
        :session="chat.current"
        server-only
        :busy="busy"
      />
      <h1
        v-else
        class="m-0 min-w-0 flex-1 truncate text-sm font-semibold text-strong"
      >
        {{ thread?.saved?.info?.title || textOf(thread?.messages[0]?.content ?? []) || tt('New session') }}
      </h1>
    </template>
    <template #empty>
      <div
        v-if="!welcome"
        class="flex min-h-0 flex-1 items-center justify-center"
      >
        <UiLoader v-if="chat.state.reading" />
        <p
          v-else-if="thread?.saved && !(thread?.error || chat.state.error)"
          class="px-4 text-center text-xs text-muted"
        >
          {{ tt('No messages have synced for this chat yet.') }}
        </p>
      </div>
    </template>
    <template #status>
      <p
        v-if="(thread?.error || chat.state.error)"
        role="alert"
        class="mx-auto p-3 text-xs text-bad"
      >
        {{ (thread?.error || chat.state.error) }}
      </p>
      <button
        v-if="thread?.queue?.length && !thread.saving && !chat.state.reading"
        type="button"
        class="mx-auto p-2 text-xs text-strong hover:bg-hover"
        @click="chat.save()"
      >
        {{ tt('Retry saving chat') }}
      </button>
    </template>
    <template #composer>
      <SessionGreeting v-if="welcome" />
      <ComposerBox
        :session-id="chat.current.meta.id"
        class="relative"
        text-only
        allow-attachments
        :commands="commands"
        queueable
        :suggest="async () => []"
        cwd=""
        :placeholder="tt('Message agent')"
        :files="thread?.files ?? []"
        :text="thread?.draft ?? ''"
        :blocked="!thread?.model || chat.state.loading || chat.state.reading || !!thread.queue?.length || (!!thread.saved && !thread.messages.length && !!(thread?.error || chat.state.error))"
        :sending="thread?.saving"
        :busy="!!chat.active?.turn"
        @update:files="chat.edit({ files: $event })"
        @update:text="chat.edit({ draft: $event })"
        @submit="chat.send()"
        @stop="chat.stop"
      >
        <template #top>
          <AppMascot
            v-if="welcome"
            class="absolute right-5 bottom-full"
          />
        </template>
        <template #bottom>
          <div class="flex min-w-0 items-center gap-1 text-xs text-muted">
            <button
              v-if="thread?.skill"
              type="button"
              class="flex min-w-0 items-center gap-1 truncate px-2 py-1 hover:bg-hover"
              :disabled="!!chat.active?.turn"
              @click="chat.skill()"
            >
              /{{ thread.skill.key }} <UiIcon name="close" />
            </button>
            <button
              v-if="thread?.connector"
              type="button"
              class="flex min-w-0 items-center gap-1 truncate px-2 py-1 hover:bg-hover"
              :disabled="!!chat.active?.turn"
              @click="chat.edit({ connector: undefined })"
            >
              {{ thread.connector.name }} <UiIcon name="close" />
            </button>
            <span class="flex-1" />
            <ComposerSessionControls
              v-if="chat.catalog?.models.length"
              :catalog="chat.catalog.models"
              :scope="{ kind: 'server' }"
              :model="thread?.model ?? ''"
              :model-disabled="!!chat.active?.turn"
              :label="model?.displayName || thread?.model || tt('Models')"
              :provider="model?.providerName || model?.provider"
              :efforts="effort.levels"
              :effort="effort.value"
              :recommended="effort.recommended"
              @update:model="chat.edit({ model: $event })"
              @update:effort="pickEffort"
            />
            <template v-else>
              <button
                type="button"
                class="truncate px-2 py-1 hover:bg-hover"
                @click="settings.open('models')"
              >
                {{ tt('No models available') }}
              </button>
              <UiIconButton
                icon="retry"
                :label="tt('Retry')"
                :disabled="chat.state.loading"
                @click="chat.load"
              />
            </template>
          </div>
        </template>
      </ComposerBox>
    </template>
  </SessionFrame>
  <button
    v-else-if="(thread?.error || chat.state.error)"
    type="button"
    class="m-auto"
    @click="chat.load"
  >
    {{ (thread?.error || chat.state.error) }} {{ tt('Retry') }}
  </button>
</template>
