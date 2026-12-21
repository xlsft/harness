<script setup lang="ts">
import { resolveSoftwareName, SOFTWARE_LOGOS } from '~/lib/cloud/software'
import { useCloudMachines } from '~/composables/settings/useCloudMachines'
import { InstanceState } from '~/gen/harness/cloud/v1/cloud_pb'

const { cloud, state, current, draft, images, packages, incompatible, reinstall, softwareLocked, pendingOffline, available, stale, busy, canSave, canConfirm, confirmReinstall, open, edit, close, cancel, save, confirmDelete, checkLimits, remove } = useCloudMachines()
const creating = computed(() => cloud.operations.filter(item => item.instanceId
  && (item.error || !cloud.instances.some(instance => instance.id === item.instanceId))))
const labels = {
  [InstanceState.UNSPECIFIED]: tt('Unavailable'),
  [InstanceState.PROVISIONING]: tt('Provisioning'),
  [InstanceState.RUNNING]: tt('Running'),
  [InstanceState.UPDATING]: tt('Updating'),
  [InstanceState.REINSTALLING]: tt('Reinstalling'),
  [InstanceState.MOVING]: tt('Moving'),
  [InstanceState.DELETING]: tt('Deleting'),
  [InstanceState.UNAVAILABLE]: tt('Unavailable'),
  [InstanceState.FAILED]: tt('Failed')
}
const title = computed<string>(() => {
  if (state.value.review) return tt('Reinstall system')
  if (state.value.deleting) return tt('Delete {0}', [current.value?.name])
  if (draft.value) return current.value ? tt('Machine settings') : tt('Add instance')
  return current.value?.name ?? ''
})
const internetDescription = computed<string | undefined>(() => {
  if (pendingOffline.value) return tt('Keep internet access on or remove the new software selections before saving.')
  if (softwareLocked.value) return tt('To install more software, enable internet access and save your changes first.')
  if (draft.value?.allowInternet === false) return tt('Internet access is available only during initial software installation.')
  return undefined
})
const used = computed<number | undefined>(() => {
  const sample = cloud.samples.at(-1)
  return sample ? Number((Number(sample.diskBytes) / 2 ** 30).toFixed(2)) : undefined
})

function softwareName(id: string) {
  const entry = cloud.catalog?.software.find(item => item.id === id)
  return entry ? resolveSoftwareName(entry) : id
}
</script>

<template>
  <UiSettingsSection
    :title="tt('Cloud machines')"
    :description="tt('Manage instances, monitor resource usage and assign access.')"
  >
    <template #actions>
      <UiButton
        v-if="cloud.canCreate"
        size="md"
        :disabled="busy || state.loading || !images.length"
        @click="edit"
      >
        <UiIcon
          name="plus"
          :size="14"
        />
        {{ tt('Add instance') }}
      </UiButton>
    </template>
    <p
      v-if="!current && !draft && (state.error || (cloud.canCreate && !images.length))"
      role="alert"
      class="set-desc mb-3"
    >
      {{ state.error || tt('No available host') }}
    </p>
    <div class="flex flex-col gap-2">
      <UiSettingsRow
        v-for="item in creating"
        :key="item.id"
        :label="item.name"
        :description="item.error || tt('Provisioning')"
        :role="item.error ? 'alert' : 'status'"
      >
        <UiButton
          v-if="item.error"
          size="md"
          @click="cloud.dismiss(item.id)"
        >
          {{ tt('Dismiss') }}
        </UiButton>
      </UiSettingsRow>
      <button
        v-for="item in cloud.instances"
        :key="item.id"
        type="button"
        class="set-tile flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-hover"
        aria-haspopup="dialog"
        @click="open(item.id)"
      >
        <UiMonogram icon="server" />
        <span class="flex min-w-0 flex-1 flex-col gap-0.5">
          <span class="truncate text-sm font-medium text-strong">{{ item.name }}</span>
          <span class="set-desc flex items-center gap-1.5">
            <span
              class="size-1.5 rounded-full"
              :class="item.state === InstanceState.RUNNING ? 'bg-ok' : 'bg-current'"
            />
            {{ labels[item.state] }}
          </span>
        </span>
        <span class="hidden text-right text-xs text-muted sm:block">
          {{ cloud.imageName(item.imageId) }}<br>
          <template v-if="item.limits">{{ tt('{0} vCPU · {1} GiB', [item.limits.vcpu, item.limits.ramGib]) }}</template>
        </span>
        <UiIcon
          name="right"
          :size="14"
          class="text-muted"
        />
      </button>
      <p
        v-if="!cloud.instances.length"
        class="set-tile px-4 py-6 text-center text-sm text-muted"
      >
        {{ cloud.canCreate ? tt('No instances yet. Add an instance to get started.') : tt('No instances yet.') }}
      </p>
    </div>
    <SettingsCloudConfirm
      v-if="current && (state.deleting || state.review)"
      v-model="state.confirmation"
      :title="title"
      :name="current.name"
      :warning="tt('All files on this machine will be permanently deleted. This cannot be undone.')"
      :action="state.review ? tt('Erase and reinstall') : tt('Confirm deletion')"
      :disabled="stale || (!!state.review && !canConfirm)"
      :busy="busy"
      :error="stale && !busy ? tt('Settings changed. Reload and try again.') : state.error"
      @cancel="cancel"
      @confirm="state.review ? confirmReinstall() : remove()"
    >
      <section
        v-if="state.review"
        class="set-tile p-4 text-sm"
      >
        <h3 class="mb-2 font-medium text-strong">
          {{ tt('Reinstall {0} with {1}?', [state.review.instanceName, cloud.imageName(state.review.targetImageId)]) }}
        </h3>
        <p class="mb-3 text-xs text-muted">
          {{ cloud.imageName(state.review.currentImageId) }} → {{ cloud.imageName(state.review.targetImageId) }}
        </p>
        <p
          v-if="state.review.softwareIds.length"
          class="mb-3 text-xs text-muted"
        >
          {{ tt('Software') }} · {{ state.review.softwareIds.map(softwareName).join(', ') }}
        </p>
      </section>
    </SettingsCloudConfirm>
    <SettingsAddDialog
      v-else-if="draft || current"
      :key="title"
      :title="title"
      :back="!!current && !!draft"
      :busy="busy"
      :error="stale && !busy ? tt('Settings changed. Reload and try again.') : state.error"
      @back="cancel"
      @close="close"
    >
      <div
        v-if="draft && draft.limits && draft.access"
        class="flex flex-col gap-3 text-xs"
      >
        <div class="set-tile grid gap-3 p-4 sm:grid-cols-2">
          <label class="flex min-w-0 flex-col gap-1.5">
            {{ tt('Machine name') }}
            <UiInput
              v-model="draft.name"
              size="regular"
              placeholder="runner"
            />
          </label>
          <div class="flex min-w-0 flex-col gap-1.5">
            {{ tt('Base image') }}
            <UiSelect
              v-if="images.length"
              v-model="draft.imageId"
              :options="images"
              :aria-label="tt('Base image')"
            />
            <span
              v-else
              class="flex h-8 items-center text-strong"
            >{{ cloud.imageName(draft.imageId) }}</span>
          </div>
          <div
            v-if="current"
            class="flex items-center justify-between sm:col-span-2"
          >
            <span class="text-muted">{{ tt('Engine') }}</span>
            {{ cloud.engineName(current.engineId) }}
          </div>
          <p
            v-if="reinstall"
            role="alert"
            class="text-bad sm:col-span-2"
          >
            {{ tt('Changing the image reinstalls the system and deletes all files.') }}
          </p>
          <p
            v-if="incompatible.length"
            role="alert"
            class="text-bad sm:col-span-2"
          >
            {{ tt('This image cannot install {0}.', [incompatible.map(softwareName).join(', ')]) }}
          </p>
        </div>
        <SettingsCloudLimits
          v-if="available"
          v-model:cpu="draft.limits.vcpu"
          v-model:ram="draft.limits.ramGib"
          v-model:disk="draft.limits.diskGib"
          :minimum-disk="state.bounds?.minimum?.diskGib"
          :available="available"
        />
        <UiButton
          v-else
          size="md"
          @click="checkLimits"
        >
          {{ tt('Retry') }}
        </UiButton>
        <UiSettingsToggle
          v-if="draft.allowInternet !== undefined"
          v-model="draft.allowInternet"
          :label="tt('Allow internet access')"
          :description="internetDescription"
          :disabled="busy"
        />
        <SettingsCloudSoftware
          v-if="packages.length"
          v-model="draft.softwareIds"
          :installed="current?.installedSoftwareIds"
          :locked="softwareLocked"
          :packages="packages"
        />
        <SettingsCommonAccess
          v-model:user-ids="draft.access.userIds"
          v-model:group-ids="draft.access.groupIds"
          :users="cloud.users"
          :groups="cloud.groups"
          :disabled="busy"
        />
      </div>
      <div
        v-else-if="current"
        class="flex flex-col gap-5"
      >
        <div class="flex flex-wrap items-center gap-2 text-xs text-muted">
          <span :class="{ 'text-ok': current.state === InstanceState.RUNNING }">{{ labels[current.state] }}</span>
          {{ cloud.imageName(current.imageId) }} · {{ cloud.engineName(current.engineId) }} · {{ current.hostName }}
        </div>
        <section
          v-if="current.limits"
          class="set-tile overflow-hidden"
          :aria-label="tt('Resource usage')"
        >
          <p
            v-if="cloud.metricsError || !cloud.samples.length"
            class="p-4 text-xs text-muted"
            role="status"
          >
            {{ cloud.metricsError || tt('No metrics yet.') }}
          </p>
          <div
            v-else
            class="grid grid-cols-2 gap-4 p-4"
          >
            <SettingsCloudUsage
              metric="cpu"
              :limit="current.limits.vcpu"
              :samples="cloud.samples"
            />
            <SettingsCloudUsage
              metric="ram"
              :limit="current.limits.ramGib"
              :samples="cloud.samples"
            />
          </div>
          <div
            v-if="used !== undefined && !cloud.metricsError"
            class="flex flex-col gap-2 border-t border-line px-4 py-3 text-xs"
          >
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-medium text-strong">{{ tt('Disk') }}</span>
              <span class="ml-auto tabular-nums text-muted">{{ tt('{0} of {1} GiB', [used, current.limits.diskGib]) }}</span>
            </div>
            <div
              role="meter"
              :aria-label="tt('Disk')"
              aria-valuemin="0"
              :aria-valuenow="used"
              :aria-valuemax="current.limits.diskGib"
              :aria-valuetext="tt('{0} of {1} GiB', [used, current.limits.diskGib])"
              class="h-1 overflow-hidden rounded-full bg-line"
            >
              <div
                class="h-full rounded-full bg-accent"
                :style="{ width: `${used / current.limits.diskGib * 100}%` }"
              />
            </div>
          </div>
        </section>
        <div class="grid grid-cols-2 gap-3 text-xs">
          <section
            :aria-label="tt('Software')"
            class="set-tile min-w-0 p-3 sm:p-4"
          >
            <h3 class="mb-3 font-medium text-muted">
              {{ tt('Software') }}
            </h3>
            <ul
              v-if="current.installedSoftwareIds.length"
              class="flex flex-col gap-2.5"
            >
              <li
                v-for="name in current.installedSoftwareIds"
                :key="name"
                class="flex min-h-5 items-center gap-2 text-strong"
              >
                <span
                  v-if="SOFTWARE_LOGOS.has(name)"
                  aria-hidden="true"
                  class="size-5 shrink-0 bg-current [mask-position:center] [mask-repeat:no-repeat]"
                  :style="SOFTWARE_LOGOS.get(name)"
                />
                <span class="wrap-anywhere [text-box:trim-both_cap_alphabetic]">{{ softwareName(name) }}</span>
              </li>
            </ul>
            <p
              v-else
              class="text-muted"
            >
              {{ tt('Base image only') }}
            </p>
          </section>
          <section
            v-if="current.access"
            :aria-label="tt('Access')"
            class="set-tile min-w-0 p-3 sm:p-4"
          >
            <h3 class="mb-3 font-medium text-muted">
              {{ tt('Access') }}
            </h3>
            <ul
              v-if="current.access.userIds.length || current.access.groupIds.length"
              class="flex flex-col gap-2.5"
            >
              <li
                v-for="user in current.access.userIds"
                :key="'user-' + user"
                class="flex min-h-5 flex-wrap items-center justify-between gap-x-2"
              >
                <span class="wrap-anywhere text-strong">{{ cloud.users.find(item => item.id === user)?.name ?? user }}</span>
                <span class="text-muted">{{ tt('User') }}</span>
              </li>
              <li
                v-for="group in current.access.groupIds"
                :key="'group-' + group"
                class="flex min-h-5 flex-wrap items-center justify-between gap-x-2"
              >
                <span class="wrap-anywhere text-strong">{{ cloud.groups.find(item => item.id === group)?.name ?? group }}</span>
                <span class="text-muted">{{ tt('Group') }}</span>
              </li>
            </ul>
            <p
              v-else
              class="text-muted"
            >
              {{ tt('Nobody assigned') }}
            </p>
          </section>
        </div>
        <button
          v-if="current.canEdit && current.access"
          :disabled="busy || state.loading"
          type="button"
          class="-mx-5 -mb-5 flex items-center gap-2.5 border-t border-line px-5 py-4 text-[13px] font-medium text-strong hover:bg-hover focus-visible:-outline-offset-2"
          @click="edit"
        >
          <UiIcon
            name="settings"
            :size="16"
          />
          {{ tt('Settings') }}
          <UiIcon
            name="right"
            class="ml-auto text-muted"
          />
        </button>
      </div>
      <template
        v-if="draft || current?.canDelete"
        #footer
      >
        <UiButton
          v-if="current?.canDelete && !draft"
          size="md"
          tone="danger"
          class="mr-auto"
          :disabled="busy || state.loading"
          @click="confirmDelete"
        >
          {{ tt('Delete') }}
        </UiButton>
        <UiButton
          v-if="draft"
          size="md"
          :disabled="busy"
          @click="cancel"
        >
          {{ tt('Cancel') }}
        </UiButton>
        <UiButton
          v-if="draft"
          size="md"
          variant="primary"
          :disabled="!canSave"
          @click="save"
        >
          <template v-if="reinstall">
            {{ tt('Review reinstall') }}
          </template>
          <template v-else>
            {{ current ? tt('Save changes') : tt('Create instance') }}
          </template>
        </UiButton>
      </template>
    </SettingsAddDialog>
  </UiSettingsSection>
</template>
