<script setup lang="ts">
import { useSidebarHistory } from '~/composables/navigation/useSidebarHistory'
import type { Server } from '~/gen/harness/mcp/v1/mcp_pb'
import type { Document } from '~/gen/harness/sync/v1/sync_pb'
import { useSidebarControls } from '~/composables/navigation/useSidebarControls'
import { sessionMeta, textOf } from '~/lib/session/reducer'
import { useWebChatStore } from '~/stores/webChat.store'
import { useWebRelayStore } from '~/stores/webRelay.store'

const props = defineProps<{ session?: string }>()
const chat = useWebChatStore()
const relay = useWebRelayStore()
const router = useRouter()
const route = useRoute()
const history = useSidebarHistory()
const view = ref<'grid' | 'list'>('grid')
const settings = useSettingsModal()
const { openSearch } = useSearch()
const { collapsed, sidebarOpen } = useSidebarControls()
const state = ref<{ missing?: boolean }>({})
const offline = ref(false)
const archived = ref(false)
const recent = computed(() => chat.threads
  .filter(item => (item.saved || item.messages.length) && !!item.saved?.info?.archived === archived.value)
  .sort((a, b) => Number(!!b.saved?.info?.pinned) - Number(!!a.saved?.info?.pinned)))
const machines = computed(() => relay.machines.filter(({ host, sessions }) => {
  return host.online || (offline.value && sessions.length)
}))
const methods = {
  toggle() {
    if (sidebarOpen.value) sidebarOpen.value = false
    else collapsed.value = !collapsed.value
  },
  navigate(page?: string) {
    sidebarOpen.value = false
    void router.push({ query: { ...route.query, session: undefined, page } })
  },
  compose(prompt: string) {
    methods.create()
    chat.edit({ draft: prompt })
  },
  useConnector(connector: Server) {
    if (relay.current) methods.create()
    chat.edit({ connector })
    methods.navigate()
  },
  useSkill(skill: Document) {
    if (relay.current) methods.create()
    chat.skill(skill)
    methods.navigate()
  },
  create() {
    methods.navigate()
    archived.value = false
    const empty = chat.threads.find(item => !item.saved && !item.turn && !item.messages.length && !item.draft && !item.skill && !item.connector && !item.files?.length)
    if (empty) chat.select(empty.id)
    else chat.start()
    relay.close()
    sidebarOpen.value = false
  },
  openSession(id: string) {
    if (chat.threads.some(item => item.id === id)) return methods.select(id)
    const target = relay.hosts.flatMap(host => host.sessions).find(item => item.id === id)
    if (!target) {
      state.value.missing = true
      return
    }
    methods.navigate()
    relay.open(target)
  },
  select(id: string) {
    methods.navigate()
    archived.value = !!chat.threads.find(item => item.id === id)?.saved?.info?.archived
    void chat.select(id)
    relay.close()
    sidebarOpen.value = false
  },
  configure(section: string) {
    sidebarOpen.value = false
    settings.open(section)
  },
  async refresh() {
    await relay.load()
    if (!props.session || relay.state.error || relay.current || state.value.missing === undefined) return
    const target = relay.hosts.flatMap(host => host.sessions).find(item => item.id === props.session)
    if (target) {
      state.value.missing = undefined
      relay.open(target)
    }
  }
}
const search = {
  get sessions() {
    const visible = chat.threads.flatMap(item => item.saved?.info && !item.saved.info.archived ? [item.saved.info] : [])
    const unique = new Map(visible.map(info => [info.id, info]))
    for (const machine of relay.machines) {
      for (const info of machine.sessions) if (!unique.has(info.id)) unique.set(info.id, info)
    }
    return [...unique.values()]
  },
  create: methods.create,
  select: methods.openSession
}
const shortcuts = { host: {
  create: methods.create,
  session: () => relay.current ?? chat.current,
  interrupt() {
    if (route.query.page) return
    if (!relay.current) return chat.stop()
    if (relay.state.online) void relay.command()
  }
} }
watch(() => relay.current?.meta.id, (id) => {
  if (id) sidebarOpen.value = false
})
watch(settings.isOpen, (open) => {
  if (!open && !chat.active?.turn) void chat.load()
})
onBeforeUnmount(relay.reset)
await Promise.all([chat.load(), relay.load(), chat.recent()])
if (props.session) methods.openSession(props.session)
</script>

<template>
  <PageFrame :shortcuts="shortcuts">
    <template #sidebar>
      <AppSidebarFrame
        v-model:collapsed="collapsed"
        v-model:open="sidebarOpen"
        :history="history"
        @search="openSearch()"
        @toggle="methods.toggle"
      >
        <AppSidebarNav
          server-only
          @create="methods.create"
          @navigate="methods.navigate"
          @close="sidebarOpen = false"
        />
        <div class="min-h-0 flex-1 overflow-y-auto px-1.5 py-3 text-xs">
          <div class="mb-1 flex items-center justify-between px-2 text-strong">
            <h2>{{ archived ? tt('Archived') : tt('Recent') }}</h2>
            <UiIconButton
              v-if="archived || chat.threads.some(item => item.saved?.info?.archived)"
              icon="archive"
              :aria-pressed="archived"
              :label="archived ? tt('Recent') : tt('Archived')"
              @click="archived = !archived"
            />
          </div>
          <template
            v-for="item in recent"
            :key="item.id"
          >
            <div
              class="group/row flex items-center"
            >
              <button
                type="button"
                class="nav-row min-w-0 flex-1 px-2 text-left hover:bg-hover"
                :class="!route.query.page && !relay.current && chat.state.active === item.id && 'nav-row-current'"
                @click="methods.select(item.id)"
              >
                <UiIcon
                  :name="item.saved?.info?.pinned ? 'pin' : 'chat'"
                  :size="13"
                />
                <UiIcon
                  v-if="item.saved?.info?.unread"
                  name="dot"
                  class="text-accent"
                />
                <span
                  class="truncate"
                  :title="item.saved?.info?.title || textOf(item.messages[0]?.content ?? []) || tt('New session')"
                >{{ item.saved?.info?.title || textOf(item.messages[0]?.content ?? []) || tt('New session') }}</span>
              </button>
              <SessionTitle
                v-if="item.saved?.info?.title"
                :session="{ meta: sessionMeta(item.saved.info) }"
                row
                server-only
                :busy="!!item.turn || item.saving || !!item.queue?.length || (chat.state.reading && item.id === chat.state.active)"
              />
            </div>
          </template>
          <p
            v-if="!recent.length && !chat.state.historyError"
            class="px-2 py-1 text-muted"
          >
            {{ tt('No recent sessions') }}
          </p>
          <button
            v-if="chat.state.historyError"
            type="button"
            class="px-2 py-1 text-left text-bad"
            @click="chat.recent"
          >
            {{ chat.state.historyError }} · {{ tt('Retry') }}
          </button>
          <div class="mt-4 flex items-center justify-between px-2 text-strong">
            <h2>{{ tt('Remote sessions') }}</h2>
            <UiIconButton
              :icon="relay.state.loading ? 'loading' : 'retry'"
              :label="tt('Refresh')"
              :disabled="relay.state.loading"
              @click="methods.refresh"
            />
          </div>
          <p
            v-if="relay.state.error"
            role="alert"
            class="p-2 text-bad"
          >
            {{ relay.state.error }}
          </p>
          <section
            v-for="{ host, sessions } in machines"
            :key="host.hostId"
            class="mt-2"
          >
            <div class="flex items-center gap-1.5 px-2 text-muted">
              <UiIcon
                name="monitor"
                :size="13"
              />
              <span
                class="min-w-0 flex-1 truncate"
                :title="host.deviceName"
              >{{ host.deviceName || host.deviceId }}</span>
              {{ host.online ? tt('Online') : tt('Offline') }}
            </div>
            <template
              v-for="item in sessions"
              :key="item.id"
            >
              <button
                type="button"
                class="nav-row w-full px-2 text-left hover:bg-hover"
                :class="relay.current?.meta.id === item.id && 'nav-row-current'"
                @click="methods.navigate(), relay.open(item)"
              >
                <span
                  class="truncate"
                  :title="item.title || item.cwd"
                >{{ item.title || item.cwd || item.id }}</span>
              </button>
            </template>
          </section>
          <button
            v-if="relay.hosts.some(host => !host.online && host.sessions.length)"
            type="button"
            class="nav-row w-full px-2 hover:bg-hover"
            :aria-expanded="offline"
            @click="offline = !offline"
          >
            <UiIcon :name="offline ? 'down' : 'right'" />{{ tt('Offline machines') }}
          </button>
        </div>
        <template #footer>
          <slot />
          <UiIconButton
            icon="settings"
            :label="tt('Settings')"
            @click="methods.configure('account')"
          />
        </template>
      </AppSidebarFrame>
    </template>
    <template #workspace>
      <main class="@container relative flex h-svh min-w-0 flex-1 flex-col">
        <p
          v-if="state.missing"
          role="alert"
          class="px-4 py-2 text-xs text-bad"
        >
          {{ tt('Session not found. Check the account and the link.') }}
        </p>
        <template v-if="typeof route.query.page === 'string' && ['artifacts', 'extensions', 'inbox', 'issues', 'knowledge'].includes(route.query.page)">
          <PageHeader class="absolute inset-x-0 top-0 z-10" />
          <ArtifactsPage
            v-if="route.query.page === 'artifacts'"
            v-model:view="view"
            server-only
            @create="methods.compose"
          />
          <KnowledgePage v-else-if="route.query.page === 'knowledge'" />
          <IssuesFrame v-else-if="route.query.page === 'issues'" />
          <InboxPage
            v-else-if="route.query.page === 'inbox'"
            server-only
            @select="methods.openSession"
          />
          <ExtensionsPage
            v-else
            server-only
            @select="methods.useSkill"
            @connect="methods.useConnector"
          />
        </template>
        <SessionRelay
          v-else-if="relay.current"
          :key="relay.current.meta.id"
        />
        <SessionChat v-else />
      </main>
      <SettingsModal server-only />
      <SearchModal :host="search" />
    </template>
  </PageFrame>
</template>
