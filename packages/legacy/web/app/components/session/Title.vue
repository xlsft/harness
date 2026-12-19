<script setup lang="ts">
import { useSessionOpen } from '~/composables/session/useSessionOpen'
import type { DropdownMenuItem } from '@nuxt/ui'
import type { ListOutputStylesResponse } from '~/gen/harness/agent/v1/agent_pb'
import type { SessionState } from '~/lib/session/types'
import type { RowMenuItem } from '~/lib/menu'
import { useSessionCommands, type SidebarCommand } from '~/composables/session/useSidebarMenu'
import { useCopyText } from '~/composables/platform/useCopyText'
import { useSettingsRead } from '~/composables/settings/useSettingsRead'
import { resolveViews, STYLE_VIEWS } from '~/stores/styles.store'
import { errorText } from '~/lib/error'

const props = defineProps<{ session: SessionState }>()
const store = useSessionStore()
const styles = useStylesStore()
const settings = useSettingsModal()
const toast = useToast()
const copy = useCopyText()
const views = resolveViews()
const state = ref<{ open?: boolean, busy?: boolean, dialog?: 'rename' | 'delete', error?: string, retry: number }>({ retry: 0 })
const input = ref<string>()
const { targets, sessionLink, feedback } = useSessionOpen(() => props.session.meta, () => state.value.open)
const { commands, exportTargets } = useSessionCommands({
  get session() { return props.session },
  sub: false,
  get children() { return store.childrenOf(props.session.meta.id).length }
}, () => {
  input.value = props.session.meta.title
  state.value.dialog = 'rename'
})

const methods = {
  async run(action: () => unknown) {
    if (state.value.busy) return
    state.value.open = undefined
    state.value.busy = true
    state.value.error = undefined
    try {
      await action()
      state.value.dialog = undefined
    } catch (cause) {
      state.value.error = errorText(cause)
      toast.add({ title: tt('Could not update the session'), description: state.value.error, color: 'error' })
    } finally {
      state.value.busy = undefined
    }
  },
  activate(command: SidebarCommand) {
    if (command.disabled) return
    state.value.error = undefined
    if (command.key === 'delete') {
      input.value = undefined
      state.value.dialog = 'delete'
      return
    }
    if (command.key === 'rename') return command.run()
    return methods.run(command.run)
  },
  confirm() {
    if (!input.value?.trim()) return
    if (state.value.dialog === 'rename') return methods.run(() => store.rename(props.session.meta.id, input.value!))
    if (input.value === props.session.meta.title) {
      const command = commands.value.find(item => item.key === 'delete')
      if (command) return methods.run(command.run)
    }
  },
  shortcut(event: KeyboardEvent) {
    if (event.defaultPrevented || event.isComposing || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return
    const key = event.key === 'Backspace' ? 'D' : event.key.toUpperCase()
    const item = commands.value.find(command => command.shortcut === key)
    if (!item) return
    event.preventDefault()
    event.stopPropagation()
    state.value.open = undefined
    void methods.activate(item)
  },
  item(item: RowMenuItem): DropdownMenuItem {
    return { label: item.label, disabled: item.disabled, onSelect: () => methods.run(item.run) }
  },
  command(item: SidebarCommand): DropdownMenuItem {
    return {
      label: item.label, kbds: item.shortcut ? [item.shortcut] : undefined, disabled: item.disabled,
      color: item.key === 'delete' ? 'error' : undefined,
      onSelect: () => methods.activate(item)
    }
  },
  choice(label: string, checked: boolean, run: () => unknown): DropdownMenuItem {
    return { label, checked, type: 'checkbox', onSelect: () => methods.run(run) }
  }
}

const writable = computed<boolean>(() => {
  const { id, moved, remote, remoteControllable } = props.session.meta
  return !moved && (!remote || (!!store.remoteControl[id] && remoteControllable))
})
const supportsStyles = computed<boolean>(() => writable.value && !props.session.meta.unsupported.includes('output_styles'))
const { data: catalog, failure } = useSettingsRead<ListOutputStylesResponse>(
  () => styles.list(props.session.meta.id),
  computed<boolean>(() => !!state.value.open && supportsStyles.value), computed<number>(() => state.value.retry)
)
const mode = computed<string | undefined>(() => {
  const { engine, acp, permissionMode } = props.session.meta
  if (engine === 'harness') return store.availableModes.find(item => item.key === permissionMode)?.label
  return acp?.modes.find(item => item.id === acp.currentModeId)?.name
})
const items = computed<DropdownMenuItem[][]>(() => {
  const { id, engine, acp, permissionMode, keepAwake, relayEnabled } = props.session.meta
  const options = engine === 'harness'
    ? store.availableModes.map(mode => methods.choice(mode.label, mode.key === permissionMode, () => store.setPermissionMode(id, mode.key)))
    : (acp?.modes ?? []).map(mode => methods.choice(mode.name, mode.id === acp?.currentModeId, () => store.setAcpMode(id, mode.id)))
  const share = exportTargets.value.map(methods.item)
  if (relayEnabled && sessionLink.value) share.unshift(methods.item({ label: tt('Copy link'), run: () => copy(sessionLink.value, tt('Link copied')) }))
  const preferences: DropdownMenuItem[] = [{
    label: tt('Transcript view'),
    children: [
      ...STYLE_VIEWS.map(view => methods.choice(views[view], styles.view(id) === view, () => styles.setView(id, view))),
      ...(styles.hasOverride(id) ? [methods.item({ label: tt('Use default'), run: () => styles.setView(id) })] : [])
    ]
  }]
  if (supportsStyles.value) {
    const choices = catalog.value?.styles.map(style => methods.choice(style.name, style.id === catalog.value?.active, async () => {
      await styles.apply(id, style.id)
      toast.add({ title: tt('Output style changed to {0}', [style.name]), color: 'success' })
    })) ?? []
    if (failure.value) {
      choices.push({
        label: tt('Retry'), description: tt('Could not load output styles.'),
        onSelect(event) {
          event.preventDefault()
          state.value.retry++
        }
      })
    } else if (!catalog.value) choices.push({ label: tt('Loading…'), loading: true, disabled: true })
    preferences.push({ label: tt('Output style'), children: [choices, [{ label: tt('New style…'), onSelect: () => settings.open('styles') }]] })
  }
  if (writable.value) preferences.push(methods.choice(tt('Keep awake for this session'), keepAwake, () => styles.keepAwake(id, !keepAwake)))
  const actions = commands.value.filter(item => item.key === 'fork').map(methods.command)
  actions.push({ label: tt('Share'), children: share })
  if (writable.value && options.length) actions.push({ label: tt('Permission mode'), children: options, slot: 'permission' })
  actions.push({ label: tt('More'), children: [[
    methods.item({ label: tt('Copy session ID'), run: () => copy(id, tt('Copied')) }),
    methods.item({ label: tt('Send feedback'), run: feedback })
  ], preferences] })
  return [
    ...(targets.value.length ? [[{ label: tt('Open in'), children: targets.value.map(methods.item) }]] : []),
    commands.value.filter(item => ['pin', 'unread', 'rename'].includes(item.key)).map(methods.command),
    actions,
    commands.value.filter(item => ['archive', 'delete'].includes(item.key)).map(methods.command)
  ]
})

watch(() => state.value.open, (open, _, cleanup) => {
  if (!open) return
  document.addEventListener('keydown', methods.shortcut, true)
  cleanup(() => document.removeEventListener('keydown', methods.shortcut, true))
})
</script>

<template>
  <h1 class="m-0 min-w-0 font-display text-sm font-semibold text-strong">
    <UDropdownMenu
      :open="!!state.open"
      :items="items"
      :content="{ align: 'start', sideOffset: 6 }"
      :ui="{ content: 'min-w-52 max-w-72', item: 'py-1.5', itemLabel: 'truncate' }"
      @update:open="state.open = $event || undefined"
    >
      <template #permission-trailing>
        <span class="text-muted">{{ mode }}</span>
        <UiIcon
          name="right"
          :size="12"
        />
      </template>
      <button
        type="button"
        :title="session.meta.title"
        :disabled="state.busy"
        class="flex max-w-full items-center gap-2 rounded-md px-1 py-1 hover:bg-hover focus-visible:outline-accent aria-expanded:bg-hover"
      >
        <span class="truncate">{{ session.meta.title }}</span>
        <UiIcon
          :name="state.busy ? 'loading' : 'down'"
          :spin="state.busy"
          class="shrink-0 text-muted"
        />
      </button>
    </UDropdownMenu>
  </h1>
  <UiModal
    v-if="state.dialog"
    open
    :label="state.dialog === 'rename' ? tt('Rename') : tt('Delete session')"
    class="w-full max-w-md bg-default"
    @dismiss="!state.busy && (state.dialog = undefined)"
  >
    <header class="dialog-head">
      <h2 class="dialog-title">
        {{ state.dialog === 'rename' ? tt('Rename') : tt('Delete session') }}
      </h2>
    </header>
    <div class="dialog-body">
      <p
        v-if="state.dialog === 'delete'"
        role="alert"
        class="mb-3 text-sm text-bad"
      >
        {{ tt('This permanently deletes the session. Sub-sessions stay.') }}
      </p>
      <label class="flex flex-col gap-2 text-sm">
        {{ state.dialog === 'rename' ? tt('Name') : tt('Type {0} to confirm.', [session.meta.title]) }}
        <UiInput
          v-model="input"
          autofocus
          :disabled="state.busy"
          @keydown.enter.prevent="state.dialog === 'rename' && methods.confirm()"
        />
      </label>
      <p
        v-if="state.error"
        role="alert"
        class="text-sm text-bad"
      >
        {{ state.error }}
      </p>
    </div>
    <div class="dialog-actions">
      <UiButton
        :disabled="state.busy"
        @click="state.dialog = undefined"
      >
        {{ tt('Cancel') }}
      </UiButton>
      <UiButton
        :tone="state.dialog === 'delete' ? 'danger' : undefined"
        :disabled="state.busy || !input?.trim() || (state.dialog === 'delete' && input !== session.meta.title)"
        @click="methods.confirm"
      >
        {{ state.dialog === 'delete' ? tt('Delete') : tt('Rename') }}
      </UiButton>
    </div>
  </UiModal>
</template>
