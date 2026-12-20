<script setup lang="ts">
import { resolveServerThemes } from '~/themes/import'
import { createServerLogo, DEFAULT_LOGO_HEIGHT } from '~/lib/serverLogo'
import { clone, create, equals } from '@bufbuild/protobuf'
import { ServerBrandingSchema, type ServerBranding } from '~/gen/harness/auth/v1/directory_pb'

const store = useBrandingStore()
const draft = ref<ServerBranding>()
const colors = computed(() => resolveServerThemes(draft.value))
const MIN_HEIGHT = 12
const MAX_HEIGHT = 32
const heights = Array.from({ length: MAX_HEIGHT - MIN_HEIGHT + 1 }, (_, i) => ({
  id: String(MIN_HEIGHT + i), label: tt('{0} px', [MIN_HEIGHT + i])
}))
const variants = [
  { key: 'darkShortLogo', mode: 'dark', label: tt('Dark · Short') },
  { key: 'darkLongLogo', mode: 'dark', label: tt('Dark · Long') },
  { key: 'lightShortLogo', mode: 'light', label: tt('Light · Short') },
  { key: 'lightLongLogo', mode: 'light', label: tt('Light · Long') }
] as const
type LogoKey = typeof variants[number]['key']
const state = ref<{ processing?: boolean, error?: string, saved?: boolean }>({})
function resolveDraft(value: ServerBranding) {
  const copy = clone(ServerBrandingSchema, value)
  copy.logoHeight ||= DEFAULT_LOGO_HEIGHT
  copy.darkShortLogo ||= copy.logoDataUrl
  copy.lightShortLogo ||= copy.logoDataUrl
  copy.logoDataUrl = ''
  return copy
}
const changed = computed(() => !!draft.value && !!store.identity && !equals(ServerBrandingSchema, draft.value, resolveDraft(store.identity)))
const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']

function discard() {
  draft.value = store.identity && resolveDraft(store.identity)
  state.value = {}
}
watch(() => store.identity, (value, previous) => {
  if (previous && value && equals(ServerBrandingSchema, previous, value)) return
  if (!previous || !value || !draft.value || equals(ServerBrandingSchema, draft.value, resolveDraft(previous))) discard()
}, { immediate: true })

async function upload(event: Event, key: LogoKey) {
  const input = event.target as HTMLInputElement
  const image = input?.files?.[0]
  const target = draft.value
  if (!input || !target || !image) return
  input.value = ''
  state.value = { processing: true }
  try {
    if (!(LOGO_TYPES.includes(image.type) || (!image.type && /\.svg$/i.test(image.name))) || image.size > 10 * 1024 * 1024) {
      state.value.error = tt('Choose an SVG, PNG, JPEG or WebP file up to 10 MB.')
      return
    }
    target[key] = await createServerLogo(image)
  } catch {
    state.value.error = tt('This image could not be opened. Choose another file.')
  } finally {
    state.value.processing = undefined
  }
}
async function save() {
  if (draft.value && changed.value && await store.save(draft.value)) {
    discard()
    state.value.saved = true
  }
}
</script>

<template>
  <UiSettingsSection
    class="mb-6"
    :title="tt('Server appearance')"
    :description="tt('Help everyone recognize this server by its name and logo in the sidebar and web console.')"
  >
    <p
      v-if="state.error || store.error"
      role="alert"
      class="py-3 text-xs text-bad"
    >
      {{ state.error || store.error }}
    </p>
    <fieldset
      v-if="draft"
      :disabled="store.saving || state.processing"
      class="flex min-w-0 flex-col gap-2"
    >
      <div class="set-tile p-4">
        <UiField
          v-model="draft.name"
          :label="tt('Server name')"
          maxlength="64"
          :placeholder="tt('Use the default name')"
        />
      </div>
      <h3 class="mt-3 text-[13px] font-semibold text-strong">
        {{ tt('Logos') }}
      </h3>
      <p class="set-desc">
        {{ tt('Use a symbol for narrow sidebars and a full logo for wider ones. SVG, PNG, JPEG or WebP up to 10 MB each.') }}
      </p>
      <div class="set-grid">
        <div
          v-for="item in variants"
          :key="item.key"
          class="set-tile flex min-w-0 items-center gap-3 p-3"
        >
          <div
            class="flex h-12 w-20 shrink-0 items-center justify-center rounded-control border border-line p-2"
            :style="{ background: colors[item.mode].tokens.surface, color: colors[item.mode].tokens.dimmed }"
          >
            <img
              v-if="draft[item.key]"
              :src="draft[item.key]"
              class="max-h-full max-w-full object-contain"
              :alt="item.label"
            >
            <span
              v-else
              role="img"
              :aria-label="tt('No logo selected')"
              :title="tt('No logo selected')"
            >
              <UiIcon
                name="slash"
                :size="20"
              />
            </span>
          </div>
          <div class="flex min-w-0 flex-1 flex-col items-start gap-1">
            <span class="text-[12.5px] font-medium text-strong">{{ item.label }}</span>
            <label class="relative cursor-pointer rounded-control text-xs text-accent hover:underline focus-within:ring-1">
              {{ draft[item.key] ? tt('Replace logo') : tt('Upload logo') }}
              <input
                type="file"
                class="absolute inset-0 w-full cursor-pointer opacity-0"
                :aria-label="item.label"
                :accept="[...LOGO_TYPES, '.svg'].join(',')"
                @change="upload($event, item.key)"
              >
            </label>
          </div>
          <UiIconButton
            v-if="draft[item.key]"
            icon="trash"
            :label="tt('Remove {0}', [item.label])"
            @click="draft[item.key] = ''"
          />
        </div>
      </div>
      <UiLevelSlider
        class="set-tile w-full! p-4!"
        :label="tt('Logo height')"
        :levels="heights"
        :model-value="String(draft.logoHeight || DEFAULT_LOGO_HEIGHT)"
        @update:model-value="draft.logoHeight = Number($event)"
      />
      <div class="mt-4 flex min-w-0 flex-col">
        <SettingsThemes
          v-model:branding="draft"
          :title="tt('Themes')"
        >
          <p class="set-sub">
            {{ tt('Choose defaults for everyone. Personal choices take priority. Save to publish new themes.') }}
          </p>
        </SettingsThemes>
      </div>
      <SettingsServerPreview :draft="draft" />
      <div class="mt-2 flex flex-wrap items-center gap-2">
        <UiButton
          size="md"
          variant="ghost"
          @click="draft = create(ServerBrandingSchema, { logoHeight: DEFAULT_LOGO_HEIGHT }); state = {}"
        >
          {{ tt('Restore defaults') }}
        </UiButton>
        <span class="flex-1" />
        <span
          v-if="state.saved && !changed"
          role="status"
          class="text-xs text-ok"
        >{{ tt('Saved') }}</span>
        <UiButton
          size="md"
          :disabled="!changed"
          @click="discard"
        >
          {{ tt('Discard') }}
        </UiButton>
        <UiButton
          size="md"
          variant="primary"
          :disabled="!changed"
          @click="save"
        >
          {{ store.saving ? tt('Saving…') : tt('Save for everyone') }}
        </UiButton>
      </div>
    </fieldset>
    <UiButton
      v-else-if="store.error"
      size="md"
      class="self-start"
      @click="store.refresh"
    >
      {{ tt('Try again') }}
    </UiButton>
    <SettingsLoader v-else />
  </UiSettingsSection>
</template>
