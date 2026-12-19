<script setup lang="ts">
import { watch } from 'vue'
import { useImageSettings } from '~/composables/settings/useImageSettings'

const props = defineProps<{ serverOnly?: boolean }>()
const {
  view, groups, adding, price, editors, pending: busy, error,
  devicePending, deviceError, mine, myOptions, defaultOptions, localOptions, localProviders, localOff, device, activeDeviceModel, actions
} = useImageSettings(props)
const selectedId = ref<string>()
const selected = computed(() => view.value?.models.find(model => model.id === selectedId.value))

watch(selected, (model) => {
  if (!model) selectedId.value = undefined
})

function backToModels() {
  selectedId.value = undefined
  price.cancel()
}
</script>

<template>
  <UiSettingsSection
    :title="tt('Images')"
    :description="tt('Connect image providers to create and edit images in chat with ImageGeneration.')"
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
      <SettingsImagesProviders
        :groups="groups"
        :local="serverOnly || localOff ? undefined : localProviders"
        @connected="actions.connected"
        @disconnected="actions.disconnected"
        @changed="actions.refresh"
        @close="adding = undefined; backToModels()"
      >
        <template #default="{ group }">
          <div class="flex flex-col gap-3 px-5 py-4">
            <UiNotice
              v-if="error"
              variant="error"
            >
              {{ error }}
            </UiNotice>
            <div
              v-if="selected?.providerId !== group.key"
              class="flex items-center justify-between gap-3"
            >
              <div>
                <h3 class="text-[13px] font-semibold text-strong">
                  {{ tt('Models') }}
                </h3>
                <p class="set-desc mt-1">
                  {{ adding === group.key ? tt('Select the image models you want to use.') : tt('Choose which models can create images in chat.') }}
                </p>
              </div>
              <SettingsAddButton
                v-if="group.provider && !adding"
                :label="tt('Add model')"
                :disabled="busy"
                @click="adding = group.key"
              />
              <UiButton
                v-if="adding === group.key"
                size="md"
                :disabled="busy"
                @click="adding = undefined"
              >
                <UiIcon
                  name="arrow-left"
                  :size="14"
                />{{ tt('Back to models') }}
              </UiButton>
            </div>
            <SettingsModelsImageAdd
              v-if="group.provider && adding === group.key"
              :provider="group.provider"
              :roles="view.roles"
              :example="group.example"
              :models="group.models"
              :busy="busy"
              @toggle="editors.toggle(group.key, $event)"
              @submit="editors.add"
            />
            <p
              v-else-if="!group.models.length"
              class="set-tile p-4 text-center text-xs text-muted"
            >
              {{ tt('No image models added yet.') }}
            </p>
            <div
              v-if="adding !== group.key && group.models.length"
              :class="selected?.providerId === group.key ? 'min-w-0' : 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,245px),1fr))] gap-2.5'"
            >
              <SettingsModelsImageRow
                v-for="model in selected?.providerId === group.key ? [selected] : group.models"
                :key="model.id"
                :model="model"
                :details="selected === model"
                :personal-default="serverOnly ? undefined : mine === model.id"
                :is-default="model.id === (mine || view.defaultModel)"
                :roles="view.roles"
                :can-manage="view.canManage"
                :busy="busy"
                :price="price"
                :remove="() => actions.remove(model.id)"
                @open="selectedId = model.id"
                @back="backToModels"
                @prefer="actions.setMine($event ? model.id : '')"
                @patch="editors.patch(model.id, $event)"
              />
            </div>
          </div>
        </template>
      </SettingsImagesProviders>
      <template v-if="!serverOnly || view.canManage">
        <div class="mb-3">
          <h3 class="text-sm font-semibold text-strong">
            {{ tt('Defaults') }}
          </h3>
          <p
            v-if="!serverOnly"
            class="set-desc mt-1"
          >
            {{ !mine && !view.defaultModel && !activeDeviceModel
              ? tt('Choose an image model to enable image generation in new chats.')
              : tt('Choose which model creates images on each device.') }}
          </p>
        </div>
        <SettingsScope
          v-slot="{ server }"
          :label="tt('Defaults')"
          :editable="view.canManage"
          :server-only="serverOnly"
        >
          <UiSettingsRow
            v-if="!server"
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
            v-if="!server && !localOff"
            variant="wide"
            :label="tt('On this device')"
            :description="tt('A local OpenAI-compatible server with an images endpoint. Kept on this device only; it wins over your image model here.')"
          >
            <div class="flex w-[300px] shrink-0 flex-col gap-2 max-sm:w-full">
              <UiSelect
                :model-value="device.provider"
                :options="localOptions"
                :aria-label="tt('Local provider')"
                :disabled="busy || devicePending"
                @update:model-value="actions.chooseDevice(String($event ?? ''))"
              />
              <UiInput
                v-if="device.provider"
                v-model="device.model"
                :disabled="devicePending"
                size="regular"
                class="w-full bg-default"
                :placeholder="tt('Model name on that server')"
                :aria-label="tt('Local image model')"
                @change="actions.setDevice()"
                @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
              />
              <span
                v-if="deviceError"
                role="alert"
                class="text-xs text-bad"
              >{{ deviceError }}</span>
              <span
                v-if="activeDeviceModel && !device.model.trim()"
                class="set-desc"
              >{{ tt('In use here: {0}', [activeDeviceModel]) }}</span>
            </div>
          </UiSettingsRow>

          <UiSettingsRow
            v-if="server"
            variant="wide"
            :label="tt('Server default')"
            :description="tt('For everyone who has not picked a model and may use this one.')"
          >
            <div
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
          </UiSettingsRow>
        </SettingsScope>
      </template>
    </template>
  </UiSettingsSection>
</template>
