<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { SCHEDULE_REFRESH, useScheduleStore } from '~/stores/schedule.store'
import { errorText } from '~/lib/library/types'
import {
  emptyScheduleDraft,
  formatWhen,
  machineText,
  originText,
  runSourceText,
  runStatusText,
  runStatusTone,
  scheduleDraftOf,
  ScheduleTriggerKind,
  cronText,
  sortSchedules,
  stateText,
  triggerText,
  type Schedule,
  type ScheduleDraft
} from '~/lib/schedule/types'
import { draftOfTemplate, SCHEDULE_TEMPLATES, type ScheduleTemplate } from '~/lib/schedule/templates'

const store = useSessionStore()
const schedules = useScheduleStore()
const { data, folders, hosts, runs, openRuns } = storeToRefs(schedules)
const draft = ref<ScheduleDraft>()
const state = ref<{
  tab: 'yours' | 'templates'
  error?: string
  notice?: string
  busy?: string
  loading?: boolean
}>({ tab: 'yours' })
const TABS = [{ value: 'yours', label: tt('Yours') }, { value: 'templates', label: tt('Templates') }] as const

const hostChoices = computed<{ value: string, label: string }[]>(() => [
  { value: '', label: tt('Wait for it') },
  ...hosts.value.map(h => ({ value: h.id, label: tt('Run on {0}', [h.name]) }))
])
const list = computed<Schedule[]>(() => sortSchedules(data.value?.schedules ?? []))

const folderOptions = computed<{ value: string, label: string }[]>(() => {
  const paths = new Set(folders.value.map(f => f.path))
  if (draft.value?.cwd) paths.add(draft.value.cwd)
  return [{ value: '', label: tt('No folder') }, ...[...paths].map(p => ({ value: p, label: p }))]
})

const modeOptions = [
  { value: '', label: tt('As in settings') },
  { value: 'default', label: tt('Ask for everything') },
  { value: 'acceptEdits', label: tt('Accept edits') },
  { value: 'auto', label: tt('Auto') },
  { value: 'plan', label: tt('Plan only') },
  { value: 'dontAsk', label: tt('Refuse what would ask') },
  { value: 'bypassPermissions', label: tt('Skip permission checks') }
]

const methods = {
  currentFolder() {
    return store.current?.meta.noFolder ? '' : store.current?.meta.cwd ?? ''
  },
  startNew() {
    draft.value = emptyScheduleDraft(methods.currentFolder())
  },
  fromTemplate(t: ScheduleTemplate) {
    draft.value = draftOfTemplate(t, methods.currentFolder())
  },
  async load() {
    try {
      await schedules.load()
      state.value.error = undefined
    } catch (error) {
      state.value.error = errorText(error)
    }
  },
  async act(id: string, action: () => Promise<unknown>) {
    if (state.value.busy) return
    state.value.busy = id
    state.value.notice = undefined
    try {
      await action()
      await methods.load()
    } catch (error) {
      state.value.error = errorText(error)
    } finally {
      state.value.busy = undefined
    }
  },
  async runNow(schedule: Schedule) {
    await methods.act(schedule.id, async () => {
      const result = await schedules.runNow(schedule.id)
      if (result.queued) {
        state.value.notice = tt('Asked {0} to run it. It starts when that machine is up.', [schedule.deviceName || tt('its machine')])
      }
    })
  },
  async toggleRuns(id: string) {
    state.value.loading = true
    try {
      await schedules.loadRuns(openRuns.value === id ? undefined : id)
    } catch (error) {
      state.value.error = errorText(error)
    } finally {
      state.value.loading = undefined
    }
  },
  openSession(id: string) {
    store.open(id)
    navigateTo({ path: '/' })
  },
  async initialize() {
    draft.value = undefined
    state.value.notice = undefined
    await Promise.all([methods.load(), schedules.loadChoices()])
  }
}

let timer: ReturnType<typeof setInterval> | undefined
watch(() => schedules.connection, methods.initialize)
onMounted(() => {
  timer = setInterval(() => {
    if (!state.value.busy && !state.value.loading) void methods.load()
  }, SCHEDULE_REFRESH)
})
onUnmounted(() => {
  clearInterval(timer)
  void schedules.loadRuns()
})
await methods.initialize()
</script>

<template>
  <PageShell :title="tt('Scheduled tasks')">
    <div class="flex flex-wrap items-center gap-2">
      <PageTabs
        v-model="state.tab"
        :tabs="TABS"
      />
      <span class="flex-1" />
      <UiButton
        variant="primary"
        size="md"
        @click="methods.startNew"
      >
        <UiIcon
          name="plus"
          :size="12"
        />{{ tt('New task') }}
      </UiButton>
    </div>

    <p class="m-0 text-[12.5px] text-muted">
      {{ tt('Tasks run on a machine where xlsft`s harness is up: what comes due while it\'s down runs when it\'s back, or is recorded as missed.') }}
      <template v-if="data && !data.synced">
        {{ tt('No server is connected, so these stay on this machine.') }}
      </template>
    </p>

    <p
      v-if="state.error"
      role="alert"
      class="m-0 border border-l-2 border-default border-l-bad px-2.5 py-1.5 text-[12.5px] text-toned"
    >
      {{ state.error }}
    </p>
    <p
      v-if="state.notice"
      role="status"
      class="m-0 border border-l-2 border-default border-l-accent px-2.5 py-1.5 text-[12.5px] text-toned"
    >
      {{ state.notice }}
    </p>

    <template v-if="state.tab === 'yours'">
      <!-- Nothing yet: a way to start from scratch, and the templates right under it. -->
      <div
        v-if="data && !list.length"
        class="flex flex-col items-center gap-3 py-10 text-center"
      >
        <span class="flex size-14 items-center justify-center rounded-full border border-line text-muted">
          <UiIcon
            name="clock"
            :size="26"
          />
        </span>
        <p class="m-0 text-[13px] text-muted">
          {{ tt('No scheduled tasks yet.') }}
        </p>
        <p class="m-0 max-w-[420px] text-[12px] text-dimmed">
          {{ tt('Start from a template below, set one up by hand, or type /loop 10m <prompt> in a session.') }}
        </p>
        <UiButton
          size="md"
          @click="methods.startNew"
        >
          {{ tt('Set up manually') }}
        </UiButton>
      </div>

      <div
        v-else-if="list.length"
        class="overflow-hidden border border-default"
      >
        <div
          v-for="(s, i) in list"
          :key="s.id"
          data-schedule
          class="flex flex-col"
          :class="{ 'border-t border-default': i > 0 }"
        >
          <div
            class="flex items-start gap-3 px-3 py-2.5"
            :class="(s.paused || s.done) && 'opacity-70'"
          >
            <SettingsMonogram :icon="s.trigger?.kind === ScheduleTriggerKind.WEBHOOK ? 'hook' : 'clock'" />
            <span class="flex min-w-0 flex-1 flex-col gap-0.5">
              <span class="flex flex-wrap items-center gap-1.5 text-[12.5px] text-strong">
                <span class="truncate">{{ s.name || s.prompt.slice(0, 60) }}</span>
                <span
                  v-if="originText(s)"
                  class="border border-default px-1 text-[10px] leading-[14px] text-muted"
                >{{ originText(s) }}</span>
                <span class="text-[11px] text-muted">· {{ stateText(s) }}</span>
              </span>
              <span class="flex items-center gap-1.5 truncate text-[11.5px] text-muted">
                <UiIcon
                  name="clock"
                  :size="11"
                />{{ triggerText(s) }}<template v-if="s.cwd"> · {{ s.cwd }}</template>
              </span>
              <span class="text-[11px] text-dimmed">
                {{ machineText(s) }}<template v-if="s.lastRun"> · {{ tt('last run {0}:', [formatWhen(s.lastRun.startedAt)]) }} <span :class="runStatusTone(s.lastRun)">{{ runStatusText(s.lastRun) }}</span></template>
              </span>
              <span
                v-if="s.problem"
                class="text-[11.5px] text-warn"
              >{{ s.problem }}</span>
            </span>
            <div class="flex shrink-0 items-center gap-0.5">
              <UiButton
                v-if="s.needsTrust"
                variant="primary"
                :disabled="!!state.busy"
                @click="methods.act(s.id, () => schedules.trust(s.id))"
              >
                {{ tt('Allow on this machine') }}
              </UiButton>
              <UiIconButton
                icon="play"
                :size="26"
                :label="tt('Run now')"
                :tooltip="tt('Run now')"
                :disabled="!!state.busy"
                @click="methods.runNow(s)"
              />
              <UiIconButton
                v-if="!s.done"
                :icon="s.paused ? 'reload' : 'stop'"
                :size="26"
                :label="s.paused ? tt('Resume') : tt('Pause')"
                :tooltip="s.paused ? tt('Resume') : tt('Pause')"
                :disabled="!!state.busy"
                @click="methods.act(s.id, () => schedules.setPaused(s.id, !s.paused))"
              />
              <UiIconButton
                v-if="!s.sessionId"
                icon="edit"
                :size="26"
                :label="tt('Edit')"
                :tooltip="tt('Edit')"
                @click="draft = scheduleDraftOf(s)"
              />
              <UiIconButton
                icon="history"
                :size="26"
                :label="tt('History')"
                :tooltip="tt('History')"
                :pressed="openRuns === s.id"
                :disabled="state.loading"
                @click="methods.toggleRuns(s.id)"
              />
              <UiIconButton
                icon="trash"
                :size="26"
                :label="tt('Delete')"
                :tooltip="tt('Delete')"
                :disabled="!!state.busy"
                @click="methods.act(s.id, () => schedules.remove(s.id))"
              />
            </div>
          </div>
          <div
            v-if="s.trigger?.kind === ScheduleTriggerKind.WEBHOOK && s.trigger?.webhookUrl"
            class="flex items-center gap-2 pr-3 pb-2.5 pl-[52px] text-[11.5px] text-muted"
          >
            <code class="min-w-0 flex-1 truncate">{{ s.trigger.webhookUrl }}</code>
            <UiButton
              :disabled="!!state.busy"
              @click="methods.act(s.id, () => schedules.rotateWebhook(s.id))"
            >
              {{ tt('New address') }}
            </UiButton>
          </div>
          <div
            v-if="!s.thisDevice && data?.deviceId && !s.deviceLocal"
            class="pr-3 pb-2.5 pl-[52px]"
          >
            <UiButton
              :disabled="!!state.busy"
              @click="methods.act(s.id, () => schedules.moveHere(s.id))"
            >
              {{ tt('Run here instead') }}
            </UiButton>
          </div>
          <div
            v-if="openRuns === s.id"
            class="flex flex-col pr-3 pb-2.5 pl-[52px]"
          >
            <span
              v-if="state.loading"
            ><UiLoader /></span>
            <span
              v-else-if="!runs.length"
              class="py-1 text-[11.5px] text-muted"
            >{{ tt('It hasn\'t run yet.') }}</span>
            <div
              v-for="r in runs"
              :key="r.id"
              class="flex flex-col gap-0.5 border-t border-default py-1.5 text-[11.5px] first:border-t-0"
            >
              <div class="flex flex-wrap items-baseline gap-2">
                <span :class="runStatusTone(r)">{{ runStatusText(r) }}</span>
                <span class="text-muted">{{ formatWhen(r.startedAt) }} · {{ runSourceText(r) }}<template v-if="r.deviceName"> · {{ r.deviceName }}</template></span>
                <UiButton
                  v-if="r.sessionId"
                  variant="ghost"
                  @click="methods.openSession(r.sessionId)"
                >
                  {{ tt('Open session') }}
                </UiButton>
              </div>
              <span
                v-if="r.summary"
                class="text-toned"
              >{{ r.summary }}</span>
              <span
                v-if="r.error"
                class="text-bad"
              >{{ r.error }}</span>
            </div>
          </div>
        </div>
      </div>
    </template>

    <template v-if="state.tab === 'templates' || (data && !list.length)">
      <div class="grid grid-cols-2 gap-x-8 gap-y-6 max-sm:grid-cols-1">
        <button
          v-for="t in SCHEDULE_TEMPLATES"
          :key="t.id"
          type="button"
          class="-m-2 flex items-start gap-3 rounded-control p-2 text-left hover:bg-hover"
          @click="methods.fromTemplate(t)"
        >
          <span class="flex size-9 shrink-0 items-center justify-center rounded-control border border-line bg-raised text-toned">
            <UiIcon
              :name="t.icon"
              :size="16"
            />
          </span>
          <span class="flex min-w-0 flex-col gap-1">
            <span class="text-[13px] text-strong">{{ t.name }}</span>
            <span class="text-[12px] leading-[1.45] text-muted">{{ t.about }}</span>
            <span class="flex items-center gap-1.5 text-[11.5px] text-dimmed">
              <UiIcon
                name="clock"
                :size="11"
              />{{ cronText(t.cron) }}
            </span>
          </span>
        </button>
      </div>
    </template>

    <ScheduledModal
      v-if="draft"
      :draft="draft"
      :folders="folderOptions"
      :modes="modeOptions"
      :hosts="hostChoices"
      @saved="state.tab = 'yours'; methods.load()"
      @close="draft = undefined"
    />
  </PageShell>
</template>
