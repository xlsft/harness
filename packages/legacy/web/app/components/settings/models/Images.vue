<script setup lang="ts">
import { useImageSettings } from '~/composables/settings/useImageSettings'
import type { ImageProviderView } from '~/lib/images/types'
import { providerTile } from '~/lib/issues/types'
import { PROVIDER_LOGOS } from '~/utils/providerLogos'

const props = defineProps<{ serverOnly?: boolean }>()
const {
  view, groups, adding, price, editors, pending: busy, error,
  mine, icons, myOptions, defaultOptions, defaultName, localOptions, localOff, device, activeDeviceModel, actions
} = useImageSettings(props)

const tileOf = (p: ImageProviderView) => providerTile(icons.value[p.id] ?? '', p.name, PROVIDER_LOGOS)
</script>

<template>
  <UiSettingsSection
    :title="tt('Images')"
    :description="tt('The model the agent uses to make images (the ImageGenerate tool). Without one, sessions have no such tool.')"
  >
    <UiNotice
      v-if="error"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ error }}
    </UiNotice>
    <template v-if="view">
      <UiSettingsRow
        v-if="!serverOnly"
        variant="wide"
        :label="tt('Your image model')"
        :description="tt('On all your devices. Server default follows what the administrator chose.')"
      >
        <div class="w-[300px] shrink-0 max-sm:w-full">
          <UiSelect
            :model-value="mine"
            :options="myOptions"
            :aria-label="tt('Your image model')"
            :disabled="busy"
            @update:model-value="actions.setMine(String($event ?? ''))"
          />
        </div>
      </UiSettingsRow>

      <UiSettingsRow
        v-if="!serverOnly && !localOff"
        variant="wide"
        :label="tt('On this device')"
        :description="tt('A local OpenAI-compatible server with an images endpoint. Kept on this device only; it wins over your image model here.')"
      >
        <div class="flex w-[300px] shrink-0 flex-col gap-2 max-sm:w-full">
          <UiSelect
            v-model="device.provider"
            :options="localOptions"
            :aria-label="tt('Local provider')"
            :disabled="busy"
          />
          <UiInput
            v-if="device.provider"
            v-model="device.model"
            size="regular"
            class="w-full bg-default"
            :placeholder="tt('Model name on that server')"
            :aria-label="tt('Local image model')"
          />
          <div class="flex gap-2">
            <UiButton
              size="sm"
              :disabled="busy || (!!device.provider && !device.model.trim())"
              @click="actions.setDevice()"
            >
              {{ tt('Save') }}
            </UiButton>
            <UiButton
              v-if="activeDeviceModel"
              size="sm"
              tone="muted"
              :disabled="busy"
              @click="actions.setDevice(true)"
            >
              {{ tt('Clear') }}
            </UiButton>
          </div>
          <span
            v-if="activeDeviceModel"
            class="set-desc"
          >{{ tt('In use here: {0}', [activeDeviceModel]) }}</span>
        </div>
      </UiSettingsRow>

      <UiSettingsRow
        variant="wide"
        :label="tt('Server default')"
        :description="view.canManage ? tt('For everyone who has not picked a model and may use this one.') : tt('Chosen by the administrator.')"
      >
        <div
          v-if="view.canManage"
          class="w-[300px] shrink-0 max-sm:w-full"
        >
          <UiSelect
            :model-value="view.defaultModel"
            :options="defaultOptions"
            :aria-label="tt('Server default image model')"
            :disabled="busy"
            @update:model-value="actions.setDefault(String($event ?? ''))"
          />
        </div>
        <span
          v-else
          class="text-[12.5px]"
          :class="defaultName ? 'text-strong' : 'text-muted'"
        >{{ defaultName || tt('None') }}</span>
      </UiSettingsRow>

      <h3 class="m-0 mt-6 text-[13px] font-semibold text-strong">
        {{ tt('Image models') }}
      </h3>
      <p class="m-0 mt-1 mb-3 text-[12px] text-muted">
        {{ tt('They run on the providers you connected in Settings > Models, with the same keys. Prices are approximate until you set them.') }}
      </p>
      <p
        v-if="!groups.length"
        class="m-0 text-[12px] text-muted"
      >
        {{ tt('Connect an OpenAI, Gemini, OpenRouter or other OpenAI-compatible provider in Settings > Models to add image models.') }}
      </p>
      <div
        v-else
        class="overflow-hidden border border-default"
      >
        <div
          v-for="(g, gi) in groups"
          :key="g.key"
          class="flex flex-col"
          :class="{ 'border-t border-default': gi > 0 }"
        >
          <div class="flex items-center gap-3 px-3 py-2.5">
            <UiMonogram
              :text="g.provider ? tileOf(g.provider) : 'PR'"
              :dim="!g.models.length"
            />
            <span class="flex min-w-0 flex-1 flex-col gap-0.5">
              <span class="flex items-center gap-2 text-[12.5px] text-strong">
                {{ g.name }}
                <span
                  v-if="g.provider?.personal"
                  class="text-[11px] text-muted"
                >{{ tt('yours') }}</span>
              </span>
              <span class="truncate text-[11.5px] text-muted">{{ g.about }}</span>
            </span>
            <UiButton
              v-if="g.provider && adding !== g.provider.id"
              size="sm"
              :disabled="busy"
              @click="adding = g.provider.id"
            >
              <UiIcon
                name="plus"
                :size="12"
              />{{ tt('Add model') }}
            </UiButton>
          </div>
          <SettingsModelsImageAdd
            v-if="g.provider && adding === g.provider.id"
            :provider="g.provider"
            :roles="view.roles"
            :example="g.example"
            :busy="busy"
            @submit="editors.add"
            @cancel="adding = undefined"
          />
          <SettingsModelsImageRow
            v-for="model in g.models"
            :key="model.id"
            :model="model"
            :roles="view.roles"
            :can-manage="view.canManage"
            :busy="busy"
            :price="price"
            @patch="editors.patch(model.id, $event)"
            @remove="actions.remove(model.id)"
          />
        </div>
      </div>
    </template>
  </UiSettingsSection>
</template>
