<script setup lang="ts">
import { useSessionNavigation } from '~/composables/session/useSessionNavigation'
import { useScheduleList } from '~/composables/schedule/useScheduleList'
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
  stateText,
  triggerText,
  type Schedule,
  type ScheduleDraft
} from '~/lib/schedule/types'
import { draftOfTemplate, SCHEDULE_TEMPLATES, type ScheduleTemplate } from '~/lib/schedule/templates'

const store = useSessionStore()
const { openSession } = useSessionNavigation()
const { connection, data, runs, openRuns, list, actions, ready } = useScheduleList()
const draft = ref<ScheduleDraft>()
const tab = ref<'yours' | 'templates'>('yours')
const TABS = [{ value: 'yours', label: tt('Yours') }, { value: 'templates', label: tt('Templates') }] as const

function resolveScheduleName(schedule: Schedule) {
  return schedule.name.trim() || Array.from(schedule.prompt.trim().replace(/\s+/g, ' ')).slice(0, 60).join('') || schedule.id
}

function startNew(template?: ScheduleTemplate) {
  const session = store.current?.meta
  const cwd = session?.noFolder ? '' : session?.cwd ?? ''
  draft.value = template ? draftOfTemplate(template, cwd) : emptyScheduleDraft(cwd)
}

watch(connection, () => {
  draft.value = undefined
})
await ready
</script>

<template>
  <PageShell :title="tt('Scheduled tasks')">
    <div class="flex flex-wrap items-center gap-2">
      <UiTabs
        v-model="tab"
        :tabs="TABS"
        :label="tt('View')"
      />
      <span class="flex-1" />
      <UiButton
        variant="primary"
        size="md"
        @click="startNew()"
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

    <UiNotice
      v-if="data && !data.enabled"
      variant="info"
    >
      <div class="flex flex-wrap items-center gap-3">
        <span>{{ tt('Automatic runs are disabled. You can still view run history.') }}</span>
        <UiButton
          size="md"
          :disabled="actions.busy"
          @click="actions.enable"
        >
          {{ tt('Enable') }}
        </UiButton>
      </div>
    </UiNotice>
    <UiNotice
      v-if="actions.error"
      variant="error"
    >
      {{ actions.error }}
    </UiNotice>
    <UiNotice
      v-if="actions.notice"
      variant="info"
    >
      {{ actions.notice }}
    </UiNotice>

    <template v-if="tab === 'yours'">
      <UiEmpty
        v-if="data && !list.length"
        icon="clock"
        :title="tt('No scheduled tasks yet.')"
        :description="tt('Start from a template below, set one up by hand, or type /loop 10m <prompt> in a session.')"
      >
        <UiButton
          size="md"
          @click="startNew()"
        >
          {{ tt('Set up manually') }}
        </UiButton>
      </UiEmpty>

      <div
        v-else-if="list.length"
        class="overflow-hidden border border-default"
      >
        <div
          v-for="(s, i) in list"
          :key="`${connection}:${s.id}`"
          data-schedule
          class="flex flex-col"
          :class="{ 'border-t border-default': i > 0 }"
        >
          <div
            class="flex items-start gap-3 px-3 py-2.5"
            :class="(s.paused || s.done) && 'opacity-70'"
          >
            <UiMonogram :icon="s.trigger?.kind === ScheduleTriggerKind.WEBHOOK ? 'hook' : 'clock'" />
            <span class="flex min-w-0 flex-1 flex-col gap-0.5">
              <span class="flex flex-wrap items-center gap-1.5 text-[12.5px] text-strong">
                <span class="truncate">{{ resolveScheduleName(s) }}</span>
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
                :disabled="actions.busy"
                @click="actions.trust(s.id)"
              >
                {{ tt('Allow on this machine') }}
              </UiButton>
              <UiIconButton
                icon="play"
                :size="26"
                :label="tt('Run now')"
                :disabled="actions.busy"
                @click="actions.runNow(s)"
              />
              <UiIconButton
                v-if="!s.done"
                :icon="s.paused ? 'reload' : 'stop'"
                :size="26"
                :label="s.paused ? tt('Resume') : tt('Pause')"
                :disabled="actions.busy"
                @click="actions.togglePaused(s)"
              />
              <UiIconButton
                v-if="!s.sessionId"
                icon="edit"
                :size="26"
                :label="tt('Edit')"
                @click="draft = scheduleDraftOf(s)"
              />
              <UiIconButton
                icon="history"
                :size="26"
                :label="tt('History')"
                :pressed="openRuns === s.id"
                :disabled="actions.loading"
                @click="actions.toggleRuns(s.id)"
              />
              <SettingsProviderRemove
                icon
                :target="resolveScheduleName(s)"
                :action="tt('Delete')"
                :warning="tt('This deletes the schedule and stops future runs.')"
                :disabled="actions.busy"
                :remove="() => actions.remove(s.id)"
              />
            </div>
          </div>
          <div
            v-if="s.trigger?.kind === ScheduleTriggerKind.WEBHOOK && s.trigger?.webhookUrl"
            class="flex items-center gap-2 pr-3 pb-2.5 pl-[52px] text-[11.5px] text-muted"
          >
            <code class="min-w-0 flex-1 truncate select-all">{{ s.trigger.webhookUrl }}</code>
            <SettingsProviderRemove
              :key="s.trigger.webhookUrl"
              :target="resolveScheduleName(s)"
              :action="tt('New address')"
              :warning="tt('The old webhook address will stop working immediately. Update every caller to use the new address.')"
              :disabled="actions.busy"
              :remove="() => actions.rotateWebhook(s.id)"
            />
          </div>
          <div
            v-if="!s.thisDevice && data?.deviceId && !s.deviceLocal"
            class="pr-3 pb-2.5 pl-[52px]"
          >
            <UiButton
              :disabled="actions.busy"
              @click="actions.moveHere(s.id)"
            >
              {{ tt('Run here instead') }}
            </UiButton>
          </div>
          <div
            v-if="openRuns === s.id"
            class="flex flex-col pr-3 pb-2.5 pl-[52px]"
          >
            <UiLoader
              v-if="actions.loading"
              variant="inline"
            />
            <UiEmpty
              v-else-if="!runs.length"
              class="py-1"
              :title="tt('It hasn\'t run yet.')"
            />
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
                  @click="openSession(r.sessionId)"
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
                class="text-bad select-text"
              >{{ r.error }}</span>
            </div>
          </div>
        </div>
      </div>
    </template>

    <template v-if="tab === 'templates' || (data && !list.length)">
      <div class="grid grid-cols-2 gap-x-8 gap-y-6 max-sm:grid-cols-1">
        <button
          v-for="t in SCHEDULE_TEMPLATES"
          :key="t.id"
          type="button"
          class="-m-2 flex items-start gap-3 rounded-control p-2 text-left hover:bg-hover"
          @click="startNew(t)"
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
      @saved="tab = 'yours'; actions.refresh()"
      @close="draft = undefined"
    />
  </PageShell>
</template>
