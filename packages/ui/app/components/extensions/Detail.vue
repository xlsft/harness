<script setup lang="ts">
import { useSkillActions } from '~/composables/extensions/useSkillActions'
import { usePluginActions } from '~/composables/extensions/usePluginActions'
import ExtensionsFacts from './Facts.vue'
import { useExtensionDetail } from '~/composables/extensions/useExtensionDetail'
// The detail of an item: what it holds, what it may do, where it comes from, its version and approval, with what can be done about it.
import { resolveExtensionFolderAction } from '~/composables/extensions/useExtensionFolder'
import type { RowMenuItem } from '~/lib/menu'
import { ExtensionKind, type ConnectorOption, type DetailTarget, type DiscoverItem, type InstalledExternalSkill } from '~/lib/extensions/types'
import { connectorStatus, providedBy, TONE_CLASS } from '~/lib/extensions/view'
import { capabilityLabel, runsPrograms, statusLabel } from '~/lib/plugins/types'
import { useExtensionsStore } from '~/stores/extensions.store'

export type { DetailTarget } from '~/lib/extensions/types'

const props = defineProps<{ target: DetailTarget, cwd: string, canManageOrg: boolean }>()
const emit = defineEmits<{ 'close': [], 'changed': [], 'open-plugin': [string], 'add-connector': [ConnectorOption], 'target': [DetailTarget] }>()
const store = useExtensionsStore()
const { detail, facts, discoverContents, run, busy, note, isCurrent } = useExtensionDetail(
  () => props.target, () => props.cwd, () => emit('changed')
)
const sheet = ref<{ close: () => void } | null>(null)
function closeAfterRemoval() {
  if (isCurrent()) closeSheet()
}

function closeSheet() {
  if (sheet.value) sheet.value.close()
  else emit('close')
}

function select(target: DetailTarget) {
  if (isCurrent()) emit('target', target)
}

const pluginActions = usePluginActions(() => props.cwd, run, {
  select: row => select({ kind: 'plugin', row }),
  isCurrent,
  notify: (message) => { if (isCurrent()) note.value = message },
  close: closeAfterRemoval
})

const title = computed(() => {
  const t = props.target
  switch (t.kind) {
    case 'skill': return t.row.command?.name ?? t.row.external?.name ?? ''
    case 'plugin': return t.row.plugin.displayName || t.row.plugin.name
    case 'connector': return t.row.name
    case 'discover': return t.item.name
    case 'marketplace': return t.market.name
  }
  return ''
})

const stored = computed<InstalledExternalSkill | undefined>(() => (props.target.kind === 'skill' ? props.target.row.external : undefined))
const entry = computed(() => (props.target.kind === 'connector' ? props.target.row.entry : undefined))

function installListing(item: DiscoverItem) {
  return run(async () => {
    const row = await store.installListing(item, props.cwd)
    select({ kind: 'plugin', row })
  })
}

const skillActions = useSkillActions(run, {
  detail,
  select: row => select({ kind: 'skill', row }),
  close: closeAfterRemoval
})

type Action = RowMenuItem & { key: string, primary?: boolean, navigation?: boolean }

function approval(approved: boolean, change: (value: boolean) => unknown, programs = false): Action {
  const label = programs ? tt('Approve: let these run with my rights') : tt('Approve on this device')
  return {
    key: 'approval', primary: !approved, label: approved ? tt('Take back approval') : label,
    run: () => change(!approved)
  }
}

function toggle(enabled: boolean, disabled: boolean, run: Action['run']): Action {
  return { key: 'toggle', label: enabled ? tt('Turn off') : tt('Turn on'), disabled, run }
}

function remove(run: Action['run']): Action {
  return { key: 'remove', label: tt('Remove'), run }
}

const actions = computed<Action[]>(() => {
  const target = props.target
  const items: Action[] = []
  if (target.kind === 'skill') {
    const { row } = target
    const { external, command } = row
    if (external && (detail.value.approved || !external.changedOnDisk)) {
      items.push(approval(!!detail.value.approved, value => skillActions.setApproval(external, value)))
    }
    if (command?.switchable && !row.blockedByPolicy) {
      items.push(toggle(!!detail.value.enabled, !!command.shadowedBy, () => skillActions.toggleEnabled(row)))
    }
    if (row.pluginId) items.push({
      key: 'plugin', navigation: true, label: tt('Open its plugin'), run: () => emit('open-plugin', row.pluginId)
    })
    const folder = resolveExtensionFolderAction(row.folder)
    if (folder) items.push({ key: 'folder', navigation: true, ...folder })
    if (external || row.canRemove) items.push(remove(() => skillActions.remove(row, props.cwd)))
  }
  if (target.kind === 'plugin') {
    const { row } = target
    const { plugin } = row
    if (plugin.status === 'not_installed') {
      return [{ key: 'install', label: tt('Install'), primary: true, run: () => pluginActions.install(row) }]
    }
    items.push(
      approval(plugin.approved, value => pluginActions.setApproval(row, value), runsPrograms(plugin.contents)),
      toggle(plugin.enabled, plugin.managed, () => pluginActions.toggleEnabled(row)),
      { key: 'update', label: tt('Update'), run: () => pluginActions.update(row) },
      { key: 'pin', label: plugin.pinned ? tt('Unpin') : tt('Pin'), run: () => pluginActions.togglePinned(row) }
    )
    if (!plugin.managed) items.push(remove(() => pluginActions.remove(row)))
  }
  if (target.kind === 'discover') {
    const { item } = target
    const { external } = detail.value
    if (item.externalId) {
      items.push({
        key: 'store', primary: true, label: external?.installed ? tt('Stored') : tt('Store, pinned to this hash'),
        disabled: !external?.hash || external.installed, run: () => skillActions.install(item.externalId)
      })
    } else if (item.pluginId) {
      const label = item.kind === ExtensionKind.SKILL ? tt('Install the plugin that holds it') : tt('Install')
      items.push({
        key: 'install', primary: true, label: item.installed ? tt('Installed') : label,
        disabled: item.installed || !!item.refusal, run: () => installListing(item)
      })
    }
  }
  if (target.kind === 'marketplace' && !target.market.builtin) {
    const { market } = target
    items.push({ key: 'update', label: tt('Update'), run: () => run(() => store.updateMarketplace(market.name), 'Up to date.') })
    if (!market.managed) items.push(remove(() => pluginActions.removeMarketplace(market)))
  }
  return items
})
</script>

<template>
  <ExtensionsSheet
    ref="sheet"
    :label="title"
    :footer="!!actions.length"
    @close="emit('close')"
  >
    <template #header>
      <h2 class="m-0 break-words text-[15px] font-semibold text-strong">
        {{ title }}
      </h2>
      <p
        v-if="target.kind === 'plugin'"
        class="m-0 text-[12px]"
        :class="target.row.plugin.status === 'active' ? 'text-ok' : target.row.plugin.status === 'disabled' ? 'text-muted' : 'text-warn'"
      >
        {{ statusLabel(target.row.plugin.status) }}
      </p>
      <p
        v-else-if="target.kind === 'connector'"
        class="m-0 text-[12px]"
        :class="TONE_CLASS[connectorStatus(target.row.status).tone]"
      >
        {{ connectorStatus(target.row.status).label }}
      </p>
      <p
        v-else-if="target.kind === 'discover'"
        class="m-0 text-[12px] text-muted"
      >
        {{ target.item.sourceLabel }}
      </p>
    </template>

    <div class="flex flex-col gap-4 text-[12.5px]">
      <UiNotice
        v-if="detail.error"
        variant="error"
      >
        {{ detail.error }}
      </UiNotice>
      <UiNotice
        v-if="note"
      >
        {{ note }}
      </UiNotice>

      <!-- A skill -->
      <template v-if="target.kind === 'skill'">
        <p class="m-0 text-toned">
          {{ target.row.command?.description ?? stored?.description }}
        </p>
        <UiNotice
          v-if="target.row.blockedByPolicy"
          variant="warning"
        >
          {{ tt('Set by your administrator: this skill can\'t run.') }}
        </UiNotice>

        <UiCard
          v-if="stored"
          data-approval
        >
          <template #header>
            <h3 class="m-0 text-[12.5px] text-strong">
              {{ tt('Approval on this device') }}
            </h3>
          </template>
          <p
            class="m-0 text-[12px]"
            :class="detail.approved ? 'text-ok' : 'text-warn'"
          >
            {{ detail.approved ? tt('Approved as it is now.') : stored.changedOnDisk ? tt('Its files no longer match what was stored. Install it again.') : tt('It doesn\'t load until you approve exactly these files.') }}
          </p>
          <ExtensionsAudits :audits="stored.audits" />
        </UiCard>

        <ExtensionsFacts :groups="facts" />
        <UiNotice
          v-for="p in target.row.command?.problems ?? []"
          :key="p"
          variant="warning"
          appearance="plain"
        >
          {{ p }}
        </UiNotice>

        <section
          v-if="detail.skill?.files.length"
          class="flex flex-col gap-1"
        >
          <h3 class="m-0 text-[12px] font-normal text-muted">
            {{ tt('Files') }}
          </h3>
          <p class="m-0 break-all text-[12px] text-toned">
            {{ detail.skill.files.join(', ') }}
          </p>
        </section>
        <section
          v-if="detail.skill?.body"
          class="flex flex-col gap-1"
        >
          <h3 class="m-0 text-[12px] font-normal text-muted">
            {{ tt('Instructions') }}
          </h3>
          <pre class="m-0 max-h-[320px] overflow-auto border border-default p-2.5 text-[12px] break-words whitespace-pre-wrap text-toned">{{ detail.skill.body }}<template v-if="detail.skill.truncated">…</template></pre>
        </section>
      </template>

      <!-- A plugin -->
      <template v-else-if="target.kind === 'plugin'">
        <p
          v-if="target.row.plugin.description"
          class="m-0 text-toned"
        >
          {{ target.row.plugin.description }}
        </p>
        <p
          v-if="target.row.plugin.reason"
          class="m-0 text-[12px] text-muted"
        >
          {{ target.row.plugin.reason }}
        </p>
        <UiNotice
          v-if="target.row.plugin.managed"
          variant="warning"
        >
          {{ tt('Set by your administrator: it stays on, and each device still approves what runs.') }}
        </UiNotice>
        <section class="flex flex-col gap-1.5">
          <h3 class="m-0 text-[12px] font-normal text-muted">
            {{ tt('What it holds') }}
          </h3>
          <ExtensionsContents :contents="target.row.plugin.contents" />
        </section>
        <section
          v-if="target.row.plugin.uiGrants.length || target.row.plugin.uiBlocked"
          class="flex flex-col gap-1.5"
          data-plugin-ui-grants
        >
          <h3 class="m-0 text-[12px] font-normal text-muted">
            {{ tt('Its panes on this device') }}
          </h3>
          <UiNotice
            v-if="target.row.plugin.uiBlocked"
            variant="warning"
          >
            {{ target.row.plugin.uiBlocked }}
          </UiNotice>
          <p class="m-0 text-[12px] text-muted">
            {{ tt('A pane asks the first time it needs each of these. What you allow holds on this device, for this version.') }}
          </p>
          <ul class="m-0 flex list-none flex-col p-0 text-[12px]">
            <li
              v-for="g in target.row.plugin.uiGrants"
              :key="g.capability"
              class="flex items-center gap-2 border-b border-line py-1.5 last:border-b-0"
            >
              <span class="min-w-0 flex-1 text-toned">{{ capabilityLabel(g.capability, target.row.plugin.contents.uiNetwork) }}</span>
              <span :class="g.granted ? 'text-ok' : 'text-muted'">{{ g.granted ? tt('Allowed') : tt('Not allowed') }}</span>
              <UiButton
                v-if="g.granted"
                size="xs"
                tone="danger"
                @click="pluginActions.revokeUi(target.row, g.capability)"
              >
                {{ tt('Revoke') }}
              </UiButton>
            </li>
          </ul>
        </section>
        <ExtensionsFacts :groups="facts" />
        <UiNotice
          v-for="(x, i) in target.row.plugin.problems"
          :key="i"
          variant="error"
          appearance="plain"
        >
          {{ x }}
        </UiNotice>
      </template>

      <!-- A connector -->
      <template v-else-if="target.kind === 'connector'">
        <p
          v-if="target.row.statusDetail"
          class="m-0 text-[12px] text-muted"
        >
          {{ target.row.statusDetail }}
        </p>
        <ExtensionsFacts :groups="facts" />
        <section
          v-if="target.row.providers.length"
          class="flex flex-col gap-1.5"
          data-providers
        >
          <h3 class="m-0 text-[12px] font-normal text-muted">
            {{ providedBy(target.row) }}
          </h3>
          <div
            v-for="p in target.row.providers"
            :key="p.server"
            class="flex items-center gap-2 border-b border-default py-1.5 text-[12px]"
          >
            <span class="min-w-0 flex-1 truncate text-toned">{{ p.server }}</span>
            <UiButton
              size="xs"
              @click="emit('open-plugin', p.pluginId)"
            >
              {{ tt('Open {0}', [p.pluginName]) }}
            </UiButton>
          </div>
          <p
            v-if="!entry"
            class="m-0 text-[12px] text-muted"
          >
            {{ tt('It comes with its plugins: approve or turn it off there.') }}
          </p>
        </section>

        <ExtensionsMcpForm
          v-if="detail.editing && entry"
          :entry="entry"
          :can-manage-org="canManageOrg"
          @saved="detail.editing = undefined; emit('changed'); closeSheet()"
          @cancel="detail.editing = undefined"
        />
        <ExtensionsMcpServer
          v-else-if="entry"
          :entry="entry"
          :folder="cwd"
          :inspection="detail.inspection"
          :inspecting="!!detail.inspecting"
          @changed="emit('changed'); closeSheet()"
          @edit="detail.editing = true"
          @failed="(m: string) => detail.error = m"
        />
      </template>

      <!-- Something to add -->
      <template v-else-if="target.kind === 'discover'">
        <UiNotice
          v-if="target.item.refusal"
          variant="warning"
        >
          {{ tt('Set by your administrator: {0}', [target.item.refusal]) }}
        </UiNotice>
        <UiNotice
          v-if="target.item.problem"
          variant="warning"
          appearance="plain"
        >
          {{ target.item.problem }}
        </UiNotice>
        <p
          v-if="target.item.description || detail.external?.description"
          class="m-0 text-toned"
        >
          {{ target.item.description || detail.external?.description }}
        </p>
        <section
          v-if="target.item.externalId"
          class="flex flex-col gap-1.5"
        >
          <h3 class="m-0 text-[12px] font-normal text-muted">
            {{ tt('Audits, as the source gives them') }}
          </h3>
          <ExtensionsAudits :audits="detail.external?.audits ?? target.item.audits" />
        </section>
        <section
          v-if="discoverContents"
          class="flex flex-col gap-1.5"
        >
          <h3 class="m-0 text-[12px] font-normal text-muted">
            {{ tt('What it holds') }}
          </h3>
          <ExtensionsContents :contents="discoverContents" />
          <UiNotice
            v-if="runsPrograms(discoverContents)"
            variant="warning"
            appearance="plain"
          >
            {{ tt('It can run programs with your rights, once you approve it.') }}
          </UiNotice>
        </section>
        <p
          v-else-if="target.item.pluginId"
          class="m-0 text-[12px] text-muted"
        >
          {{ tt('Its files aren\'t on this device yet, so what it holds is shown after installing, before anything of it runs.') }}
        </p>
        <UiCard
          v-for="o in target.item.options"
          :key="o.label"
          data-option
        >
          <template #header>
            <h3 class="m-0 flex-1 text-[12.5px] text-strong">
              {{ o.label }}
            </h3>
          </template>
          <template #trailing>
            <UiButton
              size="xs"
              :disabled="!!target.item.refusal || target.item.installed"
              @click="emit('add-connector', o)"
            >
              {{ tt('Set up') }}
            </UiButton>
          </template>
          <code class="break-all text-[12px] text-toned">{{ o.remote ? o.server?.remote?.url : [o.server?.stdio?.command, ...(o.server?.stdio?.args ?? [])].join(' ') }}</code>
          <p
            v-for="r in o.required"
            :key="r.name"
            class="m-0 text-[12px] text-muted"
          >
            {{ tt('Needs {0}', [r.name]) }}<template v-if="r.description">
              : {{ r.description }}
            </template>
          </p>
        </UiCard>
        <ExtensionsFacts :groups="facts" />
        <section
          v-if="detail.external?.files.length"
          class="flex flex-col gap-1"
        >
          <h3 class="m-0 text-[12px] font-normal text-muted">
            {{ tt('Files') }}
          </h3>
          <div
            v-for="f in detail.external.files"
            :key="f.path"
            class="flex flex-col gap-0.5"
          >
            <span class="break-all text-[12px] text-toned">{{ f.path }}</span>
            <pre
              v-if="f.path === 'SKILL.md'"
              class="m-0 max-h-[280px] overflow-auto border border-default p-2.5 text-[12px] break-words whitespace-pre-wrap text-toned"
            >{{ f.contents }}</pre>
          </div>
        </section>
      </template>

      <!-- A marketplace -->
      <template v-else>
        <p
          v-if="target.market.description"
          class="m-0 text-toned"
        >
          {{ target.market.description }}
        </p>
        <UiNotice
          v-if="target.market.refusal || target.market.problem"
          variant="warning"
          appearance="plain"
        >
          {{ target.market.refusal || target.market.problem }}
        </UiNotice>
        <ExtensionsFacts :groups="facts" />
      </template>
    </div>

    <template #actions>
      <UiButton
        v-for="action in actions"
        :key="action.key"
        size="md"
        :variant="action.primary ? 'primary' : 'outline'"
        :tone="action.key === 'remove' ? 'danger' : 'default'"
        :class="action.key === 'remove' && 'ml-auto'"
        :disabled="action.disabled || (busy && !action.navigation)"
        @click="action.run()"
      >
        {{ action.label }}
      </UiButton>
    </template>
  </ExtensionsSheet>
</template>
