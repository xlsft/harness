<script setup lang="ts">
import { create } from '@bufbuild/protobuf'
import { McpServerEntrySchema, McpServerSource } from '~/gen/harness/agent/v1/mcp_pb'
import type { Server } from '~/gen/harness/mcp/v1/mcp_pb'
import type { Document } from '~/gen/harness/sync/v1/sync_pb'
import { useWebExtensionsStore } from '~/stores/webExtensions.store'
import { useFormSubmission } from '~/composables/forms/useFormSubmission'
// The forms behind Add, and the folder chooser on the web, where there's no system dialog.
import { resolveInstallNotice, resolveMarketplaceNotice } from '~/lib/extensions/view'
import type { AddMode, ConnectorOption } from '~/lib/extensions/types'

export type { AddMode } from '~/lib/extensions/types'

const props = defineProps<{ skill?: Document, server?: Server, serverOnly?: boolean, mode: AddMode, cwd: string, trusted: boolean, folders: string[], option: ConnectorOption | null, canManageOrg: boolean }>()
const emit = defineEmits<{ close: [], done: [string], folder: [string] }>()
// Closing goes through the sheet, which slides out first and then emits close.
const sheet = ref<{ close: () => void } | null>(null)
const closeSheet = () => sheet.value ? sheet.value.close() : emit('close')
const store = useExtensionsStore()

const hosted = props.serverOnly ? useWebExtensionsStore() : undefined
const name = ref(props.skill?.key ?? '')
const description = ref('')
const body = ref(props.skill?.content ?? '')
const inProject = ref(!!props.cwd && props.trusted)
const spec = ref('')
const source = ref('')
const path = ref(props.cwd)

const TITLES: Record<AddMode, string> = { skill: 'Create a skill', install: 'Install from a folder or URL', connector: 'Add a connector', marketplace: 'Add a marketplace', folder: 'Open a folder' }
const area = 'min-h-24 w-full min-w-0 border border-accented bg-default px-2.5 py-1.5 text-[12.5px] text-strong outline-none focus:border-accent'

const { submit, pending, error } = useFormSubmission(async () => {
  if (!canSubmit.value) return
  if (props.mode === 'skill') {
    if (hosted) {
      const key = name.value.trim()
      const content = props.skill ? body.value : ['---', 'name: ' + key, 'description: ' + JSON.stringify(description.value.trim()), '---', '', body.value.trim(), ''].join('\n')
      await hosted.saveSkill(key, content, props.skill?.version)
      emit('done', tt('Saved {0}.', [key]))
      return
    }
    const { path } = await store.createSkill({ name: name.value.trim(), description: description.value.trim(), body: body.value, cwd: inProject.value ? props.cwd : '' })
    emit('done', tt('Created {0}.', [path]))
  } else if (props.mode === 'install') {
    const p = await store.installPlugin(spec.value.trim(), props.cwd)
    emit('done', resolveInstallNotice(p.id))
  } else if (props.mode === 'marketplace') {
    const marketplace = await store.addPluginMarketplace({ source: source.value.trim() })
    emit('done', resolveMarketplaceNotice(marketplace.name))
  } else if (props.mode === 'folder') {
    emit('folder', path.value.trim())
  }
})

const canSubmit = computed<boolean>(() => {
  if (props.mode === 'skill') return !!name.value.trim() && (!!props.skill || !!description.value.trim()) && (!hosted || !!body.value.trim())
  if (props.mode === 'install') return !!spec.value.trim()
  if (props.mode === 'marketplace') return !!source.value.trim()
  return !!path.value.trim()
})
</script>

<template>
  <ExtensionsSheet
    ref="sheet"
    :label="skill || server ? tt('Edit') : TITLES[mode]"
    @close="emit('close')"
  >
    <template #header>
      <h2 class="dialog-title">
        {{ skill || server ? tt('Edit') : TITLES[mode] }}
      </h2>
    </template>

    <ExtensionsMcpForm
      v-if="mode === 'connector'"
      :entry="server ? create(McpServerEntrySchema, { server, source: McpServerSource.ACCOUNT }) : null"
      :initial="option"
      :server-only="serverOnly"
      :can-manage-org="canManageOrg"
      @saved="emit('done', tt('Saved the connector.'))"
      @cancel="closeSheet()"
    />

    <form
      v-else
      class="flex flex-col gap-3 text-[12.5px]"
      :aria-label="TITLES[mode]"
      @submit.prevent="submit"
    >
      <UiNotice
        v-if="error"
        variant="error"
      >
        {{ error }}
      </UiNotice>

      <template v-if="mode === 'skill'">
        <label class="dialog-field">
          <span class="text-strong">{{ tt('Name') }}</span>
          <UiInput
            v-model="name"
            :disabled="!!skill"
            size="regular"
            spellcheck="false"
            placeholder="tidy-imports"
          />
        </label>
        <label
          v-if="!skill"
          class="dialog-field"
        >
          <span class="text-strong">{{ tt('What it\'s for, and when the agent should use it') }}</span>
          <UiInput
            v-model="description"
            size="regular"
          />
        </label>
        <label class="dialog-field">
          <span class="text-strong">{{ tt('Instructions') }}</span>
          <textarea
            v-model="body"
            :class="area"
          />
        </label>
        <label
          v-if="!hosted && cwd && trusted"
          class="dialog-option"
        >
          <UiToggle
            v-model="inProject"
            :label="tt('In this project, so it travels with the repository')"
          />
          <span class="text-toned">{{ tt('In this project, so it travels with the repository') }}</span>
        </label>
        <p
          v-if="!hosted"
          class="m-0 text-[12px] text-muted"
        >
          {{ inProject ? tt('Written to {0}/.harness/skills.', [cwd]) : 'Written to your personal skills, ~/.harness/skills.' }}
        </p>
      </template>

      <template v-else-if="mode === 'install'">
        <label class="dialog-field">
          <span class="text-strong">{{ tt('name@marketplace, a folder or a repository') }}</span>
          <UiInput
            v-model="spec"
            size="regular"
            spellcheck="false"
            placeholder="owner/repo"
          />
        </label>
        <p class="m-0 text-[12px] text-muted">
          {{ tt('It stays on this device. Nothing of it runs until you read what it holds and approve exactly that.') }}
        </p>
      </template>

      <template v-else-if="mode === 'marketplace'">
        <label class="dialog-field">
          <span class="text-strong">{{ tt('owner/repo, a git URL, a URL of a marketplace.json, or a folder') }}</span>
          <UiInput
            v-model="source"
            size="regular"
            spellcheck="false"
            placeholder="owner/repo"
          />
        </label>
        <p class="m-0 text-[12px] text-muted">
          {{ tt('Adding one fetches its catalog. Nothing is installed.') }}
        </p>
      </template>

      <template v-else>
        <label class="dialog-field">
          <span class="text-strong">{{ tt('Path on this device') }}</span>
          <UiInput
            v-model="path"
            size="regular"
            spellcheck="false"
          />
        </label>
        <div
          v-if="folders.length"
          class="flex flex-col"
        >
          <span class="pb-1 text-muted">{{ tt('Recent') }}</span>
          <button
            v-for="f in folders"
            :key="f"
            type="button"
            class="set-tile cursor-pointer truncate px-3 py-2.5 text-left text-toned hover:bg-hover"
            :title="f"
            @click="emit('folder', f)"
          >
            {{ f }}
          </button>
        </div>
      </template>

      <div class="flex flex-row-reverse flex-wrap gap-2 pt-2">
        <UiButton
          type="submit"
          variant="primary"
          size="md"
          :disabled="pending || !canSubmit"
        >
          {{ skill ? tt('Save') : mode === 'skill' ? tt('Create') : mode === 'install' ? tt('Install') : mode === 'marketplace' ? tt('Add') : tt('Open') }}
        </UiButton>
        <UiButton
          size="md"
          @click="closeSheet()"
        >
          {{ tt('Cancel') }}
        </UiButton>
      </div>
    </form>
  </ExtensionsSheet>
</template>
