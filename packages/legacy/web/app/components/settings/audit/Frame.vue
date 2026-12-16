<script setup lang="ts">
import { useAuditEvents } from '~/composables/settings/useAuditLog'
import { summarizeActivity } from '~/lib/enterprise/activity'
import type { AuditEventView } from '~/lib/enterprise/types'

const CATEGORIES = [
  { value: '', label: tt('Everything') },
  { value: 'auth', label: tt('Sign-ins') },
  { value: 'user', label: tt('Users') },
  { value: 'group', label: tt('Groups') },
  { value: 'provider', label: tt('Providers and keys') },
  { value: 'policy', label: tt('Policy') },
  { value: 'sign_in', label: tt('Sign-in settings') },
  { value: 'mfa', label: tt('Second factor') },
  { value: 'quota', label: tt('Quotas') },
  { value: 'scim', label: tt('User sync (SCIM)') },
  { value: 'device', label: tt('Devices') },
  { value: 'mcp', label: tt('MCP servers') },
  { value: 'vcs', label: tt('Code hosting') }
]
const OUTCOMES = [{ value: '', label: tt('Any result') }, { value: 'success', label: tt('Succeeded') }, { value: 'failure', label: tt('Failed') }]

const {
  rows: events, refresh, next, loading, error, more, filter, clearFilters, connected, note, exporting, exportCsv, exportError
} = useAuditEvents()
const AUDIT_PAGE_SIZE = 8
const state = ref<{ open?: string, filters?: boolean, page: number, hover?: number }>({ page: 0 })
const activity = computed<ReturnType<typeof summarizeActivity>>(() => summarizeActivity(events.value))
const summary = computed<{ label: string, value: number }[]>(() => [
  { label: tt('Events'), value: events.value.length },
  { label: tt('Succeeded'), value: activity.value.succeeded },
  { label: tt('Failed'), value: activity.value.failed },
  { label: tt('Unique actors'), value: activity.value.actors }
])
const offset = computed<number>(() => state.value.page * AUDIT_PAGE_SIZE)
const active = computed<number>(() => Object.values(filter.value).filter(Boolean).length)

const methods = {
  async older() {
    if (loading.value) return
    if (offset.value + AUDIT_PAGE_SIZE >= events.value.length && next.value) await more()
    if (offset.value + AUDIT_PAGE_SIZE < events.value.length) state.value.page++
  },
  interval(index: number) {
    const bucket = activity.value.buckets[index]
    if (!bucket) return ''
    return tt('{0} – {1} · {2} succeeded · {3} failed', [new Date(bucket.start).toLocaleString(), new Date(bucket.end).toLocaleString(), bucket.success, bucket.failure])
  }
}
watch(events, (rows) => {
  if (!rows.length) state.value = { filters: state.value.filters, page: 0 }
})
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' })
function details(e: AuditEventView) {
  try {
    return JSON.stringify(JSON.parse(e.details), null, 2)
  } catch {
    return e.details
  }
}

const label = 'flex min-w-0 flex-col gap-2 text-[12.5px] font-medium text-strong'
</script>

<template>
  <UiSettingsSection
    :title="tt('Logging')"
    :description="tt('See who signed in or changed access, policies and provider keys. Passwords and key values stay private.')"
  >
    <template #actions>
      <UiButton
        size="md"
        :disabled="exporting"
        @click="exportCsv"
      >
        <UiIcon
          name="download"
          :size="14"
        />
        {{ exporting ? tt('Exporting…') : tt('Export CSV') }}
      </UiButton>
    </template>
    <div class="mb-3 flex flex-wrap items-center gap-2">
      <div class="grid w-full min-w-0 grid-cols-2 gap-2 sm:w-auto sm:flex-1">
        <UiSelect
          v-model="filter.action"
          :aria-label="tt('Category')"
          :options="CATEGORIES"
        />
        <UiSelect
          v-model="filter.outcome"
          :aria-label="tt('Result')"
          :options="OUTCOMES"
        />
      </div>
      <UiButton
        size="md"
        :aria-expanded="!!state.filters"
        @click="state.filters = !state.filters"
      >
        {{ active ? tt('Filters ({0})', [active]) : tt('Filters') }}
        <UiIcon
          :name="state.filters ? 'up' : 'down'"
          :size="14"
        />
      </UiButton>
      <UiButton
        v-if="active"
        size="md"
        @click="clearFilters"
      >
        {{ tt('Clear filters') }}
      </UiButton>
    </div>
    <div
      v-if="state.filters"
      class="set-tile mb-3 grid gap-3 p-4 sm:grid-cols-2"
    >
      <label :class="label">{{ tt('Actor') }}
        <UiInput
          v-model="filter.actor"
          type="search"
          :placeholder="tt('Name, email or id')"
          size="regular"
          class="w-full bg-default font-normal"
        />
      </label>
      <label :class="label">{{ tt('Target') }}
        <UiInput
          v-model="filter.target"
          type="search"
          :placeholder="tt('Email, id or name')"
          size="regular"
          class="w-full bg-default font-normal"
        />
      </label>
      <label :class="label">{{ tt('From') }}
        <UiInput
          v-model="filter.from"
          :aria-label="tt('From')"
          type="datetime-local"
          size="regular"
          class="w-full bg-default font-normal"
        />
      </label>
      <label :class="label">{{ tt('To') }}
        <UiInput
          v-model="filter.to"
          :aria-label="tt('To')"
          type="datetime-local"
          size="regular"
          class="w-full bg-default font-normal"
        />
      </label>
    </div>
    <p
      v-if="note"
      role="status"
      class="set-sub"
    >
      {{ note }}
    </p>
    <UiNotice
      v-if="error || exportError"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ error || exportError }}
      <UiButton
        v-if="error"
        size="md"
        @click="next ? more() : refresh()"
      >
        {{ tt('Retry') }}
      </UiButton>
    </UiNotice>

    <SettingsLoader
      v-if="loading && !events.length"
      inline
    />
    <template v-else-if="events.length">
      <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div
          v-for="tile in summary"
          :key="tile.label"
          class="set-tile flex flex-col gap-1 p-3"
        >
          <span class="text-xs text-muted">{{ tile.label }}</span>
          <strong class="text-xl font-semibold text-strong tabular-nums">{{ tile.value }}</strong>
        </div>
      </div>
      <div class="set-tile my-3 p-4">
        <div class="flex flex-wrap items-center gap-3 text-xs text-muted">
          <h3 class="mr-auto font-semibold text-strong">
            {{ tt('Activity') }}
          </h3>
          <span class="flex items-center gap-1.5"><span class="size-2 bg-accent" />{{ tt('Succeeded') }}</span>
          <span class="flex items-center gap-1.5"><span class="size-2 bg-bad" />{{ tt('Failed') }}</span>
        </div>
        <p class="mt-2 min-h-5 text-xs text-muted">
          <template v-if="state.hover !== undefined">
            {{ methods.interval(state.hover) }}
          </template>
          <template v-else-if="next">
            {{ tt('Showing the latest {0} matching events. Load older events to extend the chart.', [events.length]) }}
          </template>
          <template v-else>
            {{ tt('All matching events, from the first to the most recent.') }}
          </template>
        </p>
        <div class="relative mt-4 flex h-36 gap-1 pl-8">
          <div
            v-for="tick in [0, activity.peak]"
            :key="tick"
            class="absolute right-0 left-8 border-t border-line"
            :class="tick ? 'top-0' : 'bottom-0'"
          >
            <span class="absolute -top-2 -left-8 text-xs text-muted">{{ tick }}</span>
          </div>
          <div
            v-for="(bucket, index) in activity.buckets"
            :key="bucket.start"
            role="img"
            tabindex="0"
            :aria-label="methods.interval(index)"
            class="relative flex flex-1 flex-col justify-end rounded-control hover:bg-hover focus-visible:bg-hover"
            @mouseenter="state.hover = index"
            @mouseleave="state.hover = undefined"
            @focus="state.hover = index"
            @blur="state.hover = undefined"
          >
            <div
              class="mx-auto w-2/3 max-w-12 bg-bad"
              :style="{ height: bucket.failure / activity.peak * 100 + '%' }"
            />
            <div
              class="mx-auto w-2/3 max-w-12 bg-accent"
              :style="{ height: bucket.success / activity.peak * 100 + '%' }"
            />
          </div>
        </div>
        <div class="mt-2 flex justify-between gap-2 pl-8 text-xs text-muted">
          <span>{{ when(events[events.length - 1]!.at) }}</span>
          <span
            v-if="events.length > 1"
            class="text-right"
          >{{ when(events[0]!.at) }}</span>
        </div>
        <UiButton
          v-if="next"
          size="md"
          class="mt-3"
          :disabled="loading"
          @click="more"
        >
          {{ tt('Load older events') }}
        </UiButton>
      </div>
      <div class="mb-2 flex flex-wrap items-center gap-2">
        <h3 class="mr-auto text-sm font-semibold text-strong">
          {{ tt('Events') }}
        </h3>
        <span class="text-xs text-muted tabular-nums">{{ offset + 1 }}–{{ Math.min(offset + AUDIT_PAGE_SIZE, events.length) }}</span>
        <UiIconButton
          icon="arrow-left"
          :label="tt('Newer events')"
          :disabled="!state.page || loading"
          @click="state.page--"
        />
        <UiIconButton
          icon="arrow-right"
          :label="tt('Older events')"
          :disabled="loading || (!next && offset + AUDIT_PAGE_SIZE >= events.length)"
          @click="methods.older"
        />
      </div>
      <div class="set-tile divide-y divide-line overflow-hidden">
        <div
          v-for="e in events.slice(offset, offset + AUDIT_PAGE_SIZE)"
          :key="e.id"
          class="flex flex-col overflow-hidden"
        >
          <button
            type="button"
            class="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left text-xs hover:bg-hover"
            :aria-expanded="state.open === e.id"
            @click="state.open = state.open === e.id ? undefined : e.id"
          >
            <span class="w-full shrink-0 text-xs text-muted sm:w-40">{{ when(e.at) }}</span>
            <span
              class="min-w-0 break-all font-medium text-strong"
            >{{ e.action }}</span>
            <span class="order-last w-full truncate text-xs text-muted sm:order-none sm:w-auto sm:min-w-0 sm:flex-1">{{ [e.actor || e.actorId, e.target || e.targetId].filter(Boolean).join(' · ') }}</span>
            <span
              class="flex items-center gap-1.5 text-xs text-muted"
            ><span
              class="size-2 rounded-chip"
              :class="e.outcome === 'failure' ? 'bg-bad' : 'bg-accent'"
            />{{ e.outcome === 'failure' ? tt('Failed') : tt('Succeeded') }}</span>
            <UiIcon
              :name="state.open === e.id ? 'down' : 'right'"
              :size="14"
              class="text-muted"
            />
          </button>
          <dl
            v-if="state.open === e.id"
            class="m-0 grid grid-cols-[auto_minmax(0,1fr)] break-words gap-x-4 gap-y-1 border-t border-default px-3 py-2 text-[11.5px]"
          >
            <dt class="text-muted">
              {{ tt('Result') }}
            </dt><dd class="m-0 text-toned">
              {{ e.outcome }}
            </dd>
            <dt class="text-muted">
              {{ tt('Actor') }}
            </dt><dd class="m-0 text-toned">
              {{ [e.actor, e.actorId, e.actorIp].filter(Boolean).join(' · ') || 'anonymous' }}
            </dd>
            <dt class="text-muted">
              {{ tt('Target') }}
            </dt><dd class="m-0 text-toned">
              {{ [e.targetType, e.target, e.targetId].filter(Boolean).join(' · ') || '—' }}
            </dd>
            <dt class="text-muted">
              {{ tt('Details') }}
            </dt><dd class="m-0">
              <pre class="m-0 font-mono text-[11.5px] break-all whitespace-pre-wrap text-toned">{{ details(e) }}</pre>
            </dd>
          </dl>
        </div>
      </div>
    </template>
    <p
      v-else-if="!loading && !error"
      class="set-tile m-0 px-3 py-5 text-center text-[12.5px] text-muted"
    >
      {{ tt('No events match.') }}
    </p>
    <SettingsAuditDecisions />
    <SettingsAuditMcp
      v-if="connected"
      class="mt-6"
    />
  </UiSettingsSection>
</template>
