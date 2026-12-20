<script setup lang="ts">
// Session view (Main.dc.html and the Main* screens): sidebar · header + transcript + composer · right panes (several can be open side by side).
import { useSettingsRead } from '~/composables/settings/useSettingsRead'
import { SplitterGroup, SplitterPanel } from 'reka-ui'
import { layoutWidth } from '~/lib/panes/layout'
import { usePaneWorkspace } from '~/composables/panes/usePaneLayout'
import { usePaneViewport } from '~/composables/panes/usePaneViewport'

const store = useSessionStore()
const styles = useStylesStore()
const route = useRoute()
const { panes, tree, width: paneAreaWidth } = usePaneWorkspace()
const { workspace, ready, paneArea, wide } = usePaneViewport(paneAreaWidth)
const chat = useTemplateRef<InstanceType<typeof SplitterPanel>>('chat')
const CHAT_MIN_WIDTH = 320

// Session details is a summary column, not something to cover the transcript with.
const covering = computed(() => panes.value.filter(p => p !== 'details').at(-1))

// Initial share of the pane area: the natural width of the outer row's panes, within 12-70%.
const paneShare = computed(() => {
  if (!tree.value || !import.meta.client) return 40
  const px = layoutWidth(tree.value)
  return Math.min(70, Math.max(12, (px / Math.max(window.innerWidth - 260, 1)) * 100))
})

// The new-session form: asked for (?new=1), or nothing to show yet on a client without sessions.
const composing = computed(() => route.query.new === '1' || (store.ready && !store.order.length))
const session = computed(() => composing.value ? undefined : store.current)
// A session of another machine is read-only here unless the user drives it through the relay.
const readOnly = computed(() => !!session.value?.meta.remote && !(store.remoteControl[session.value.meta.id] && session.value.meta.remoteControllable))
// Standalone clients retain the normal view when synchronized settings are unavailable.
useSettingsRead(() => styles.read())
useShortcuts()
useShowRequests()
useSlashActions()
</script>

<template>
  <UDashboardGroup
    unit="px"
    storage="local"
    storage-key="harness-layout-2"
  >
    <AppSidebar />

    <div
      ref="workspace"
      class="h-svh min-w-0 flex-1"
    >
      <SplitterGroup
        v-if="ready"
        :key="session?.meta.id ?? 'none'"
        direction="horizontal"
        :auto-save-id="`harness-main-split-${session?.meta.id ?? 'none'}`"
        class="size-full"
      >
        <SplitterPanel
          id="main"
          ref="chat"
          :order="0"
          collapsible
          size-unit="px"
          :min-size="CHAT_MIN_WIDTH"
          :collapsed-size="0"
          :inert="chat?.isCollapsed"
          class="@container flex min-h-0 min-w-0 flex-col"
        >
          <template v-if="session">
            <PageHeader
              bordered
              class="relative flex-nowrap"
            >
              <SessionHeader :session="session" />
            </PageHeader>
            <TranscriptFrame
              :view="styles.view(session.meta.id)"
              :session="session"
              class="min-h-0 flex-1"
            />
            <!-- Over the chat's last 24px, so the chat scrolls behind the top of the text box -->
            <div class="pointer-events-none relative z-10 -mt-6 shrink-0 px-5 pb-[11px]">
              <div class="pointer-events-auto mx-auto flex max-w-[790px] flex-col gap-1.5">
                <AccountCloud :session="session" />
                <RemoteNotice
                  v-if="readOnly"
                  :session="session"
                />
                <ComposerFrame
                  v-else
                  :session="session"
                />
              </div>
            </div>
          </template>
          <SessionCreate v-else-if="composing" />
          <div
            v-else
            class="flex flex-1 items-center justify-center text-[12.5px] text-muted"
          >
            {{ store.error || tt('Connecting to the harness client…') }}
          </div>
        </SplitterPanel>

        <template v-if="session && tree && wide">
          <UiSplitHandle
            dir="row"
            :class="chat?.isCollapsed && 'opacity-0 focus-visible:opacity-100'"
          />
          <SplitterPanel
            id="panes"
            :order="1"
            :default-size="paneShare"
            :min-size="8"
            class="@container flex min-h-0 min-w-0 flex-col"
          >
            <PageHeader
              v-if="chat?.isCollapsed"
              bordered
            >
              <SessionHeader :session="session">
                <template #title>
                  <h1
                    class="m-0 min-w-0 truncate px-1 font-display text-sm font-semibold text-strong"
                    :title="session.meta.title"
                  >
                    {{ session.meta.title || tt('Untitled session') }}
                  </h1>
                  <UiIconButton
                    icon="right"
                    :label="tt('Open session')"
                    :size="32"
                    @click="chat?.expand()"
                  />
                </template>
              </SessionHeader>
            </PageHeader>
            <div
              ref="paneArea"
              class="min-h-0 flex-1"
            >
              <PaneLayout
                :node="tree"
                :session="session"
              />
            </div>
          </SplitterPanel>
        </template>
      </SplitterGroup>
    </div>

    <div
      v-if="session && !wide && covering"
      class="fixed inset-0 z-40 bg-default"
    >
      <PaneHost
        :pane="covering"
        :session="session"
      />
    </div>
  </UDashboardGroup>
</template>
