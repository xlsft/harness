<script setup lang="ts">
import { ExtensionKind, type DetailTarget, type DiscoverItem } from '~/lib/extensions/types'
import { auditSummary, connectorStatus, installsLabel, providedBy } from '~/lib/extensions/view'
import { statusLabel } from '~/lib/plugins/types'

const props = defineProps<{ target: Exclude<DetailTarget, { kind: 'marketplace' }> }>()
const emit = defineEmits<{ open: [], add: [DiscoverItem] }>()
const listing = computed(() => props.target.kind === 'discover' ? props.target.item : undefined)
const external = computed(() => props.target.kind === 'skill' ? props.target.row.external : undefined)
const installs = computed(() => listing.value?.installs ?? external.value?.installs)
const app = computed<boolean>(() => props.target.kind === 'connector' || listing.value?.kind === ExtensionKind.CONNECTOR)
const kit = computed<boolean>(() => props.target.kind === 'plugin' || listing.value?.kind === ExtensionKind.PLUGIN)
const name = computed<string>(() => {
  const t = props.target
  if (t.kind === 'discover') return t.item.name
  if (t.kind === 'connector') return t.row.name
  if (t.kind === 'plugin') return t.row.plugin.displayName || t.row.plugin.name
  return t.row.command?.name || t.row.external?.name || ''
})
const description = computed(() => {
  const t = props.target
  if (t.kind === 'connector') return t.row.providers.length ? providedBy(t.row) : t.row.badges.join(' · ')
  if (t.kind === 'skill') return t.row.command?.description || t.row.external?.description
  if (t.kind === 'plugin') return t.row.plugin.description
  return t.item.refusal || t.item.problem || t.item.description || t.item.tags.join(' · ')
})
const status = computed(() => {
  const t = props.target
  if (t.kind === 'connector') return connectorStatus(t.row.status).label
  if (t.kind === 'plugin') return t.row.plugin.status === 'active' ? tt('Installed') : statusLabel(t.row.plugin.status)
  if (t.kind === 'skill') {
    if (t.row.blockedByPolicy) return tt('Blocked by policy')
    if (t.row.external && !t.row.external.approved) return tt('Needs approval')
    return t.row.command?.enabled === false ? tt('Off') : tt('Installed')
  }
  return auditSummary(t.item.audits)?.label
})
</script>

<template>
  <article
    class="flex min-w-0 cursor-pointer flex-col justify-between gap-3 rounded-box bg-strong/5 p-4 hover:bg-strong/10"
    data-extension-tile
    @click="emit('open')"
  >
    <div class="flex min-w-0 items-center gap-3">
      <UiMonogram
        :text="app ? name.toLowerCase() : undefined"
        :icon="app ? 'globe' : kit ? 'box' : 'page'"
        class="size-9 bg-default"
      />
      <div class="min-w-0">
        <button
          type="button"
          class="block max-w-full cursor-pointer text-left text-sm font-medium wrap-anywhere text-strong hover:text-accent"
          @click.stop="emit('open')"
        >
          {{ name }}
        </button>
        <div class="truncate text-xs text-muted">
          {{ app ? tt('App') : kit ? tt('Kit') : tt('Skill') }}
          <template v-if="listing?.externalId">
            · {{ listing.sourceLabel }}
          </template>
          <template v-if="listing?.publisher">
            · {{ listing.publisher }}
          </template>
        </div>
      </div>
    </div>
    <p
      v-if="description"
      class="m-0 line-clamp-2 text-xs wrap-anywhere text-muted"
    >
      {{ description }}
    </p>
    <div class="mt-auto flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
      <div class="flex flex-wrap items-center gap-2">
        <span
          v-if="installs"
          class="font-medium text-toned tabular-nums"
          :title="installs.toLocaleString()"
        >{{ installsLabel(installs) }}</span>
        <span v-if="status">{{ status }}</span>
        <span v-if="external?.audits.length">{{ auditSummary(external.audits)?.label }}</span>
      </div>
      <UiButton
        v-if="listing"
        size="sm"
        class="bg-default"
        :disabled="!!listing.refusal"
        :aria-label="app ? tt('Connect {0}', [name]) : tt('Install {0}', [name])"
        @click.stop="emit('add', listing)"
      >
        {{ app ? tt('Connect') : tt('Install') }}
      </UiButton>
      <UiButton
        v-else
        size="sm"
        class="bg-default"
        :aria-label="tt('Manage {0}', [name])"
        @click.stop="emit('open')"
      >
        {{ tt('Manage') }}
      </UiButton>
    </div>
  </article>
</template>
