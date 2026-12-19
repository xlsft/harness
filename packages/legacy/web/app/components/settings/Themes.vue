<script setup lang="ts">
import { computed, nextTick, onMounted, ref, useTemplateRef } from 'vue'
import { useAppearance } from '~/composables/settings/useAppearance'
import type { ServerBranding } from '~/gen/harness/auth/v1/directory_pb'
import type { Theme, ThemeKind } from '~/themes'
import { readTheme, resolveServerThemes } from '~/themes/import'

defineProps<{ title: string }>()
const branding = defineModel<ServerBranding>('branding')
const settings = useAppearance()
const toast = useToast()
const rows = useTemplateRef<HTMLElement[]>('rows')
const picker = useTemplateRef<HTMLInputElement>('picker')
const state = ref<{
  adding?: boolean
  format?: 'json' | 'vscode'
  pending?: boolean
  error?: string
  removing?: Theme
}>({})

const methods = {
  async reveal(kind?: ThemeKind) {
    await nextTick()
    for (const row of rows.value ?? []) {
      if (kind && row.dataset.kind !== kind) continue
      const active = row.querySelector<HTMLElement>('[aria-checked="true"]')
      if (!active) continue
      const left = active.offsetLeft
      const right = left + active.offsetWidth
      if (left < row.scrollLeft) row.scrollLeft = left
      else if (right > row.scrollLeft + row.clientWidth) row.scrollLeft = right - row.clientWidth
    }
  },
  select(kind: ThemeKind, id: string) {
    if (branding.value) branding.value[`${kind}Theme`] = id
    else settings.setTheme(kind, id)
  },
  selected(kind: ThemeKind) {
    return branding.value ? catalog.value[kind].id : settings.appearance.value[kind]
  },
  removable(theme: Theme) {
    return branding.value ? theme.id.startsWith('server-') : settings.isCustom(theme)
  },
  async remove() {
    const theme = state.value.removing
    if (!theme) return false
    if (branding.value) {
      branding.value.customThemes = catalog.value.themes
        .filter(item => methods.removable(item) && item.id !== theme.id)
        .map(item => JSON.stringify(item))
      if (branding.value[`${theme.kind}Theme`] === theme.id) methods.select(theme.kind, '')
    } else settings.removeTheme(theme)
    return true
  },
  pick(format: 'json' | 'vscode') {
    state.value.format = format
    picker.value?.click()
  },
  async upload() {
    const input = picker.value
    const file = input?.files?.[0]
    const draft = branding.value
    if (!input || !file || !state.value.format || state.value.pending) return
    input.value = ''
    state.value.pending = true
    try {
      const theme = await readTheme(file, state.value.format, draft ? 'server' : 'personal')
      if (draft !== branding.value) {
        state.value = { adding: true, error: tt('Server settings changed. Choose the file again.') }
        return
      }
      if (draft) {
        draft.customThemes.push(JSON.stringify(theme))
        methods.select(theme.kind, theme.id)
      } else settings.importTheme(theme)
      state.value = {}
      await methods.reveal(theme.kind)
      toast.add({ title: tt('Imported {0}', [theme.name]), color: 'neutral' })
    } catch {
      state.value.pending = undefined
      state.value.error = tt('Choose a valid theme file up to 2 MB in the selected format.')
    }
  }
}

const catalog = computed<ReturnType<typeof resolveServerThemes>>(() => branding.value ? resolveServerThemes(branding.value) : settings.server.value)
const themes = computed<Theme[]>(() => branding.value ? catalog.value.themes : settings.themes.value)
const THEME_KINDS: { kind: ThemeKind, title: string, desc: string }[] = [
  { kind: 'light', title: tt('Light theme'), desc: tt('Used in light mode, and in System mode while the OS is light.') },
  { kind: 'dark', title: tt('Dark theme'), desc: tt('Used in dark mode, and in System mode while the OS is dark.') }
]

onMounted(() => methods.reveal())
</script>

<template>
  <div class="flex flex-wrap items-center gap-3">
    <h2 class="set-h flex-1">
      {{ title }}
    </h2>
    <UiButton
      size="md"
      @click="state.adding = true"
    >
      <UiIcon
        name="plus"
        :size="14"
      />
      {{ tt('Add theme') }}
    </UiButton>
  </div>
  <slot />
  <div
    v-for="k in THEME_KINDS"
    :key="k.kind"
    class="set-row flex-col items-stretch! gap-2.5"
  >
    <div class="flex flex-wrap items-center gap-2">
      <div class="set-label min-w-0 flex-1 basis-48">
        <span>{{ k.title }}<span
          v-if="!branding && settings.kind.value === k.kind"
          class="ml-2 text-xs text-muted"
        >{{ tt('in use') }}</span></span>
        <span class="set-desc">{{ k.desc }}</span>
      </div>
      <UiButton
        v-if="!branding && settings.preferences.value[k.kind]"
        size="md"
        class="ml-auto bg-default"
        @click="methods.select(k.kind, '')"
      >
        {{ tt('Use server default') }}
      </UiButton>
    </div>
    <div
      ref="rows"
      role="radiogroup"
      :aria-label="k.title"
      :data-kind="k.kind"
      class="relative flex gap-2.5 overflow-x-auto pb-2"
    >
      <button
        v-for="t in themes.filter(x => x.kind === k.kind)"
        :key="t.id"
        type="button"
        role="radio"
        :aria-checked="methods.selected(k.kind) === t.id"
        class="flex w-45 shrink-0 flex-col overflow-hidden border bg-default text-left outline-none focus-visible:border-accent"
        :class="methods.selected(k.kind) === t.id ? 'border-accent' : 'border-line hover:border-line-strong'"
        @click="methods.select(k.kind, t.id)"
      >
        <SettingsAppearanceTheme :theme="t" />
        <span class="flex h-8 items-center gap-2 border-t border-line px-2.5 text-xs">
          <span
            class="min-w-0 flex-1 truncate text-strong"
            :title="t.name"
          >{{ t.name }}</span>
          <UiIcon
            v-if="!branding && t.id.startsWith('server-')"
            name="server"
            :title="tt('Server')"
            :size="13"
          />
          <span
            v-if="methods.removable(t)"
            role="button"
            :aria-label="tt('Remove {0}', [t.name])"
            :title="tt('Remove')"
            class="text-muted hover:text-bad"
            tabindex="0"
            @keydown.enter.stop.prevent="state.removing = t"
            @keydown.space.stop.prevent="state.removing = t"
            @click.stop="state.removing = t"
          ><UiIcon
            name="trash"
            :size="12"
          /></span>
          <UiIcon
            v-if="methods.selected(k.kind) === t.id"
            name="check"
            :size="13"
            class="text-accent"
          />
        </span>
      </button>
    </div>
  </div>
  <SettingsProviderRemove
    v-if="state.removing"
    external
    open
    :target="state.removing.name"
    :action="tt('Remove')"
    :warning="tt('Removing a selected theme restores the default theme.')"
    :remove="methods.remove"
    @update:open="state.removing = undefined"
  />
  <UiModal
    v-if="state.adding"
    open
    appear
    data-settings-controls
    :label="tt('Add theme')"
    class="max-h-full w-full max-w-sm overflow-auto bg-default"
    @dismiss="!state.pending && (state = {})"
  >
    <header class="dialog-head">
      <h2 class="dialog-title">
        {{ tt('Add theme') }}
      </h2>
      <UiIconButton
        icon="close"
        :label="tt('Close')"
        :disabled="state.pending"
        @click="state = {}"
      />
    </header>
    <div class="dialog-body flex flex-col gap-3">
      <p class="set-desc">
        {{ branding ? tt('Save for everyone to publish this theme on the server.') : tt('This theme will be saved in this browser.') }}
      </p>
      <UiButton
        size="md"
        :disabled="state.pending"
        :aria-busy="state.pending && state.format === 'json'"
        @click="methods.pick('json')"
      >
        <UiIcon
          :name="state.pending && state.format === 'json' ? 'loading' : 'upload'"
          :spin="state.pending && state.format === 'json'"
          :size="14"
        />
        {{ tt('Upload theme JSON…') }}
      </UiButton>
      <UiButton
        size="md"
        :disabled="state.pending"
        :aria-busy="state.pending && state.format === 'vscode'"
        @click="methods.pick('vscode')"
      >
        <UiIcon
          :name="state.pending && state.format === 'vscode' ? 'loading' : 'upload'"
          :spin="state.pending && state.format === 'vscode'"
          :size="14"
        />
        {{ tt('Import VS Code theme…') }}
      </UiButton>
      <input
        ref="picker"
        type="file"
        accept=".json,.jsonc,application/json"
        hidden
        @change="methods.upload"
      >
      <p
        v-if="state.error"
        role="alert"
        class="text-xs text-bad"
      >
        {{ state.error }}
      </p>
    </div>
  </UiModal>
</template>
