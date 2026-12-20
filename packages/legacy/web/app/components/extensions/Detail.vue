<script setup lang="ts">
import { useExtensionSheet } from '~/composables/extensions/useExtensionSheet'
import type { ConnectorOption, DetailTarget, InstalledExternalSkill } from '~/lib/extensions/types'
import { providedBy, TONE_CLASS } from '~/lib/extensions/view'
import { capabilityLabel, runsPrograms } from '~/lib/plugins/types'
import ExtensionsFacts from './Facts.vue'
import ExtensionsSection from './Section.vue'

export type { DetailTarget } from '~/lib/extensions/types'

const props = defineProps<{ editable?: boolean, serverOnly?: boolean, canUse?: boolean, target: DetailTarget, cwd: string, canManageOrg: boolean }>()
const emit = defineEmits<{ 'use': [], 'close': [], 'changed': [], 'open-plugin': [string], 'add-connector': [ConnectorOption], 'target': [DetailTarget] }>()
const { summary, detail, facts, busy, note, revokeUi } = useExtensionSheet(props, {
  changed: () => emit('changed'),
  close: closeSheet,
  select: target => emit('target', target),
  openPlugin: id => emit('open-plugin', id)
})
const sheet = ref<{ close: () => void } | null>(null)

function closeSheet() {
  if (sheet.value) sheet.value.close()
  else emit('close')
}

const stored = computed<InstalledExternalSkill | undefined>(() => (props.target.kind === 'skill' ? props.target.row.external : undefined))
const entry = computed(() => (props.target.kind === 'connector' ? props.target.row.entry : undefined))
</script>

<template>
  <ExtensionsSheet
    ref="sheet"
    :label="summary.title"
    :footer="serverOnly ? canUse || editable : !!summary.actions.length"
    @close="emit('close')"
  >
    <template #header>
      <h2 class="m-0 break-words text-[15px] font-semibold text-strong">
        {{ summary.title }}
      </h2>
      <p
        v-if="summary.status"
        class="m-0 text-xs"
        :class="TONE_CLASS[summary.status.tone]"
      >
        {{ summary.status.label }}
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

      <template v-if="target.kind === 'discover'">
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
      </template>
      <p
        v-if="summary.description"
        class="m-0 text-toned"
      >
        {{ summary.description }}
      </p>
      <p
        v-if="summary.reason"
        class="m-0 text-xs text-muted"
      >
        {{ summary.reason }}
      </p>

      <template v-if="target.kind === 'skill'">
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
            <template v-if="detail.approved">
              {{ tt('Approved as it is now.') }}
            </template>
            <template v-else-if="stored.changedOnDisk">
              {{ tt('Its files no longer match what was stored. Install it again.') }}
            </template>
            <template v-else>
              {{ tt('It doesn\'t load until you approve exactly these files.') }}
            </template>
          </p>
          <ExtensionsAudits :audits="stored.audits" />
        </UiCard>
      </template>
      <UiNotice
        v-else-if="target.kind === 'plugin' && target.row.plugin.managed"
        variant="warning"
      >
        {{ tt('Set by your administrator: it stays on, and each device still approves what runs.') }}
      </UiNotice>
      <UiNotice
        v-else-if="target.kind === 'marketplace' && (target.market.refusal || target.market.problem)"
        variant="warning"
        appearance="plain"
      >
        {{ target.market.refusal || target.market.problem }}
      </UiNotice>
      <ExtensionsSection
        v-if="target.kind === 'discover' && target.item.externalId"
        :title="tt('Audits, as the source gives them')"
      >
        <ExtensionsAudits :audits="detail.external?.audits ?? target.item.audits" />
      </ExtensionsSection>

      <ExtensionsSection
        v-if="summary.contents"
        :title="tt('What it holds')"
      >
        <ExtensionsContents :contents="summary.contents" />
        <UiNotice
          v-if="target.kind === 'discover' && runsPrograms(summary.contents)"
          variant="warning"
          appearance="plain"
        >
          {{ tt('It can run programs with your rights, once you approve it.') }}
        </UiNotice>
      </ExtensionsSection>
      <p
        v-else-if="target.kind === 'discover' && target.item.pluginId"
        class="m-0 text-[12px] text-muted"
      >
        {{ tt('Its files aren\'t on this device yet, so what it holds is shown after installing, before anything of it runs.') }}
      </p>
      <ExtensionsSection
        v-if="target.kind === 'plugin' && (target.row.plugin.uiGrants.length || target.row.plugin.uiBlocked)"
        :title="tt('Its panes on this device')"
        data-plugin-ui-grants
      >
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
              @click="revokeUi(target.row, g.capability)"
            >
              {{ tt('Revoke') }}
            </UiButton>
          </li>
        </ul>
      </ExtensionsSection>
      <template v-if="target.kind === 'discover'">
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
      </template>

      <ExtensionsFacts :groups="facts" />
      <UiNotice
        v-for="(problem, index) in summary.problems"
        :key="index"
        :variant="target.kind === 'plugin' ? 'error' : 'warning'"
        appearance="plain"
      >
        {{ problem }}
      </UiNotice>

      <template v-if="target.kind === 'connector'">
        <ExtensionsSection
          v-if="target.row.providers.length"
          :title="providedBy(target.row)"
          data-providers
        >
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
        </ExtensionsSection>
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
      <template v-else-if="target.kind === 'skill'">
        <ExtensionsSection
          v-if="detail.skill?.files.length"
          :title="tt('Files')"
          compact
        >
          <p class="m-0 break-all text-[12px] text-toned">
            {{ detail.skill.files.join(', ') }}
          </p>
        </ExtensionsSection>
        <ExtensionsSection
          v-if="detail.skill?.body"
          :title="tt('Instructions')"
          compact
        >
          <pre class="m-0 max-h-[320px] overflow-auto border border-default p-2.5 text-[12px] break-words whitespace-pre-wrap text-toned">{{ detail.skill.body }}<template v-if="detail.skill.truncated">…</template></pre>
        </ExtensionsSection>
      </template>
      <ExtensionsSection
        v-if="target.kind === 'discover' && detail.external?.files.length"
        :title="tt('Files')"
        compact
      >
        <div
          v-for="f in detail.external.files"
          :key="f.path"
          class="flex flex-col gap-0.5"
        >
          <span class="break-all text-[12px] text-toned select-all">{{ f.path }}</span>
          <pre
            v-if="f.path === 'SKILL.md'"
            class="m-0 max-h-[280px] overflow-auto border border-default p-2.5 text-[12px] break-words whitespace-pre-wrap text-toned"
          >{{ f.contents }}</pre>
        </div>
      </ExtensionsSection>
    </div>

    <template #actions>
      <slot name="edit" />
      <UiButton
        v-if="serverOnly && canUse"
        @click="emit('use')"
      >
        {{ tt('Use in chat') }}
      </UiButton>
      <UiButton
        v-for="action in serverOnly ? [] : summary.actions"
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
