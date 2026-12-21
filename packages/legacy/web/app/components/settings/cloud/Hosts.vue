<script setup lang="ts">
import { clone, create } from '@bufbuild/protobuf'
import { computed, ref, useId, watch } from 'vue'
import {
  AddHostRequestSchema, InspectHostKeyRequestSchema, PrepareHostRequestSchema, RemoveHostRequestSchema, ResourcesSchema, UpdateHostRequestSchema,
  type AddHostRequest, type Host, type InspectHostKeyResponse, type PlanDisableHostResponse, type PreparedHost, type RemoveHostRequest, type UpdateHostRequest
} from '~/gen/harness/cloud/v1/cloud_pb'
import { useCloudStore } from '~/stores/cloud.store'

const cloud = useCloudStore()
const formId = useId()
const state = ref<{
  error?: string
  pending?: boolean
  confirming?: boolean
  port?: string
  inspection?: InspectHostKeyResponse
  prepared?: PreparedHost
  review?: PlanDisableHostResponse
}>({})
const endpoint = ref(create(InspectHostKeyRequestSchema))
const credentials = ref(create(PrepareHostRequestSchema))
const registration = ref<AddHostRequest>()
const removal = ref<RemoveHostRequest>()
const draft = ref<UpdateHostRequest>()

const methods = {
  add(local?: Host) {
    draft.value = undefined
    state.value = {}
    registration.value = create(AddHostRequestSchema, { requestId: crypto.randomUUID(), name: local?.name })
    endpoint.value = create(InspectHostKeyRequestSchema)
    credentials.value = create(PrepareHostRequestSchema, {
      username: 'root', engineId: local?.engineId ?? engines.value[0]?.value, localRevision: local?.revision
    })
  },
  remove(host: Host) {
    if (busy.value || !host.canRemove || host.revision !== draft.value?.revision) return
    draft.value = undefined
    state.value = {}
    endpoint.value = create(InspectHostKeyRequestSchema, { address: host.address })
    credentials.value = create(PrepareHostRequestSchema, { username: 'root' })
    removal.value = create(RemoveHostRequestSchema, { hostId: host.id, revision: host.revision })
  },
  back() {
    if (busy.value) return
    if (state.value.review) {
      state.value = {}
      return
    }
    state.value.error = undefined
    if (credentials.value.confirmedFingerprintSha256) {
      credentials.value.password = ''
      if (removal.value) removal.value.confirmedName = ''
      credentials.value.confirmedFingerprintSha256 = ''
    } else {
      state.value.inspection = undefined
    }
  },
  async connect() {
    const registrationRequest = registration.value
    const target = removal.value
    if (busy.value || (!registrationRequest && !target)) return
    state.value.pending = true
    state.value.error = undefined
    try {
      if (state.value.prepared && registrationRequest) {
        await cloud.addHost(clone(AddHostRequestSchema, registrationRequest))
        methods.finish()
        return
      }
      if (!state.value.inspection) {
        const address = endpoint.value.address.trim()
        const port = state.value.port ? Number(state.value.port) : undefined
        if (!address || (registrationRequest && (!registrationRequest.name.trim() || !engines.value.some(engine => engine.value === credentials.value.engineId)))
          || (port !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535))) {
          state.value.error = tt('Fill in all connection fields.')
          return
        }
        if (registrationRequest) registrationRequest.name = registrationRequest.name.trim()
        endpoint.value = create(InspectHostKeyRequestSchema, { address, port })
        const inspection = await cloud.inspectHostKey({ address, port })
        if (!inspection.inspectionId || !inspection.fingerprintSha256) {
          state.value.error = tt('Unavailable')
          return
        }
        state.value.inspection = inspection
        return
      }
      if (!credentials.value.confirmedFingerprintSha256) {
        credentials.value.inspectionId = state.value.inspection.inspectionId
        credentials.value.confirmedFingerprintSha256 = state.value.inspection.fingerprintSha256
        return
      }
      if (!credentials.value.username.trim() || !credentials.value.password) {
        state.value.error = tt('Fill in all connection fields.')
        return
      }
      if (target) {
        if (!state.value.confirming) {
          state.value.confirming = true
          return
        }
        if (!canConfirm.value) return
        const request = clone(RemoveHostRequestSchema, target)
        request.requestId = crypto.randomUUID()
        request.username = credentials.value.username
        request.password = credentials.value.password
        request.inspectionId = credentials.value.inspectionId
        request.confirmedFingerprintSha256 = credentials.value.confirmedFingerprintSha256
        credentials.value.password = ''
        try {
          await cloud.removeHost(request)
        } finally {
          request.password = ''
        }
        methods.finish()
        return
      }
      if (!registrationRequest) return
      const request = clone(PrepareHostRequestSchema, credentials.value)
      credentials.value.password = ''
      request.username = request.username.trim()
      request.requestId = crypto.randomUUID()
      try {
        await cloud.prepareHost(request, registrationRequest.name)
      } finally {
        request.password = ''
      }
      methods.finish()
    } catch (cause) {
      if (target) {
        state.value.confirming = undefined
        target.confirmedName = ''
      }
      if (credentials.value.confirmedFingerprintSha256 && !state.value.prepared) {
        state.value.inspection = undefined
        credentials.value.confirmedFingerprintSha256 = ''
        credentials.value.inspectionId = ''
      }
      state.value.error = cloud.message(cause)
    } finally {
      state.value.pending = undefined
    }
  },
  review(name: string, prepared: PreparedHost) {
    if (busy.value || !prepared.defaultLimits) return
    credentials.value = create(PrepareHostRequestSchema)
    state.value = { prepared }
    registration.value = create(AddHostRequestSchema, {
      requestId: crypto.randomUUID(), name, registrationId: prepared.registrationId,
      limits: clone(ResourcesSchema, prepared.defaultLimits)
    })
  },
  edit(host: Host) {
    if (!host.limits) return
    state.value = {}
    draft.value = create(UpdateHostRequestSchema, {
      requestId: crypto.randomUUID(),
      hostId: host.id,
      name: host.name,
      enable: host.enabled,
      revision: host.revision,
      limits: clone(ResourcesSchema, host.limits)
    })
  },
  close() {
    if (busy.value) return
    methods.finish()
  },
  finish() {
    credentials.value.password = ''
    registration.value = undefined
    removal.value = undefined
    draft.value = undefined
    state.value = {}
  },
  async save() {
    const request = draft.value
    if (busy.value || !request?.limits || !canSave.value || !selected.value) return
    state.value.error = undefined
    state.value.pending = true
    try {
      if (selected.value.enabled && !request.enable) {
        if (!state.value.review) {
          state.value.review = await cloud.planDisableHost({
            hostId: request.hostId,
            revision: request.revision,
            limits: clone(ResourcesSchema, request.limits)
          })
          request.requestId = crypto.randomUUID()
          return
        }
        if (!state.value.review.plan?.id) return
        await cloud.confirmPlan({
          requestId: request.requestId,
          confirmation: { case: 'moveAndDisablePlanId', value: state.value.review.plan.id }
        })
        state.value.review = undefined
      } else {
        const update = clone(UpdateHostRequestSchema, request)
        update.name = renamed.value ? request.name?.trim() : undefined
        if (!selected.value.online) {
          update.limits = undefined
          update.enable = false
        }
        await cloud.updateHost(update)
      }
      draft.value = undefined
    } catch (cause) {
      state.value.error = cloud.message(cause)
    } finally {
      state.value.pending = undefined
    }
  }
}

const removing = computed<Host | undefined>(() => cloud.hosts.find(host => host.id === removal.value?.hostId))
const canConfirm = computed<boolean>(() => !!removing.value?.canRemove && removing.value.revision === removal.value?.revision
  && removing.value.name === removal.value.confirmedName && !!credentials.value.password)
const dialogTitle = computed<string>(() => {
  if (removal.value) return tt('Uninstall Hypervisor')
  return installing.value ? tt('Install Hypervisor') : tt('Add host')
})
const setups = computed(() => cloud.operations.filter(item => !item.instanceId))
const localSetup = computed(() => setups.value.some(item => item.local && !item.error))
const installing = computed<boolean>(() => credentials.value.localRevision !== undefined)
const busy = computed<boolean>(() => !!(state.value.pending || cloud.busy))
const engines = computed(() => cloud.catalog?.engines.filter(engine => engine.available)
  .map(engine => ({ value: engine.id, label: engine.name })) ?? [])
const action = computed<string>(() => {
  if (busy.value) return tt('Connecting…')
  if (state.value.prepared) return tt('Add host')
  if (removal.value && credentials.value.confirmedFingerprintSha256) return tt('Next')
  if (credentials.value.confirmedFingerprintSha256) return installing.value ? tt('Install') : tt('Prepare host')
  if (state.value.inspection) return tt('I verified the fingerprint')
  return tt('Check host')
})
const selected = computed<Host | undefined>(() => cloud.hosts.find(host => host.id === draft.value?.hostId))
const renamed = computed(() => draft.value?.name?.trim() !== selected.value?.name)
const canSave = computed(() => !!selected.value && !!draft.value?.name?.trim()
  && selected.value.revision === draft.value.revision
  && (selected.value.online || renamed.value)
  && !(renamed.value && selected.value.enabled && !draft.value.enable))
const editError = computed<string | undefined>(() => {
  if (selected.value?.revision !== draft.value?.revision) return tt('Settings changed. Reload and try again.')
  if (renamed.value && selected.value?.enabled && !draft.value?.enable) return tt('Save the new name before disabling this host.')
  return state.value.error
})

watch(removing, (host) => {
  if (!host && removal.value) methods.finish()
})

watch(() => registration.value?.limits, () => {
  if (registration.value) registration.value.requestId = crypto.randomUUID()
}, { deep: true })

watch(() => [draft.value?.name, draft.value?.enable, draft.value?.limits], () => {
  if (draft.value) draft.value.requestId = crypto.randomUUID()
}, { deep: true })
</script>

<template>
  <UiSettingsSection
    :title="tt('Cloud machine hosts')"
    :description="tt('Choose where instances can run and set resource limits for each host.')"
  >
    <template #actions>
      <UiButton
        size="md"
        :disabled="busy || !engines.length"
        @click="methods.add()"
      >
        <UiIcon
          name="plus"
          :size="14"
        />
        {{ tt('Add host') }}
      </UiButton>
    </template>
    <div class="flex flex-col gap-2">
      <UiSettingsRow
        v-for="item in setups"
        :key="item.id"
        :label="item.name"
        :description="item.error || (item.prepared ? item.prepared.address : tt('Installing Hypervisor…'))"
        :role="item.error ? 'alert' : 'status'"
      >
        <UiButton
          v-if="item.prepared"
          size="md"
          :disabled="busy"
          @click="methods.review(item.name, item.prepared)"
        >
          {{ tt('Review limits') }}
        </UiButton>
        <UiButton
          v-else-if="item.error"
          size="md"
          @click="cloud.dismiss(item.id)"
        >
          {{ tt('Dismiss') }}
        </UiButton>
      </UiSettingsRow>
      <button
        v-for="host in cloud.hosts"
        :key="host.id"
        type="button"
        class="set-tile flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-hover"
        aria-haspopup="dialog"
        :disabled="!host.limits"
        @click="methods.edit(host)"
      >
        <UiMonogram
          icon="server"
          :dim="!host.enabled || !host.online"
        />
        <span class="flex min-w-0 flex-1 flex-col gap-0.5">
          <span class="truncate text-sm font-medium text-strong">{{ host.name }}</span>
          <span class="set-desc truncate">
            {{ host.thisServer ? tt('This server') : host.address }} · {{ cloud.engineName(host.engineId) }}
            <span v-if="!host.online && !(host.thisServer && localSetup)"> · {{ tt('Offline') }}</span>
            <span v-if="!host.enabled"> · {{ tt('Disabled') }}</span>
          </span>
          <span
            v-if="host.overCapacity"
            role="alert"
            class="text-xs text-bad"
          >
            {{ tt('Over capacity. New placements are blocked. Existing limits are unchanged.') }}
          </span>
        </span>
        <span
          v-if="host.online && host.limits && host.allocated"
          class="hidden text-right text-xs text-muted tabular-nums sm:block"
        >
          <span class="block">{{ tt('{0}/{1} vCPU · {2}/{3} GiB RAM', [Math.max(0, host.limits.vcpu - host.allocated.vcpu), host.limits.vcpu, Math.max(0, host.limits.ramGib - host.allocated.ramGib), host.limits.ramGib]) }}</span>
          <span>{{ tt('{0}/{1} GiB disk', [Math.max(0, host.limits.diskGib - host.allocated.diskGib), host.limits.diskGib]) }}</span>
        </span>
        <UiIcon
          name="right"
          :size="14"
          class="text-muted"
        />
      </button>
    </div>
  </UiSettingsSection>
  <SettingsCloudConfirm
    v-if="state.confirming && removal && removing"
    v-model="removal.confirmedName"
    :title="tt('Uninstall Hypervisor')"
    :name="removing.name"
    :warning="removing.thisServer ? tt('This removes the Hypervisor service and its credentials. Harness will keep running on this server.') : tt('This removes the Hypervisor service, its credentials and this host from Harness.')"
    :action="tt('Uninstall')"
    :busy="busy"
    :disabled="!canConfirm"
    :error="!removing.canRemove || removal.revision !== removing.revision ? tt('Settings changed. Reload and try again.') : undefined"
    @cancel="methods.close"
    @confirm="methods.connect"
  />
  <SettingsAddDialog
    v-else-if="registration || removal"
    :title="dialogTitle"
    :back="!!state.inspection && !state.prepared"
    :busy="busy"
    :error="state.error"
    @close="methods.close"
    @back="methods.back"
  >
    <p
      v-if="removing"
      class="mb-3 text-sm font-medium wrap-anywhere"
    >
      {{ removing.name }}
    </p>
    <div
      v-if="state.prepared?.hardware && registration?.limits"
      class="flex flex-col gap-3 text-xs"
    >
      <div class="set-tile flex items-center justify-between gap-3 p-4">
        <span class="truncate">{{ registration.name }} · {{ state.prepared.address }}</span>
        {{ cloud.engineName(state.prepared.engineId) }}
      </div>
      <SettingsCloudLimits
        v-model:cpu="registration.limits.vcpu"
        v-model:ram="registration.limits.ramGib"
        v-model:disk="registration.limits.diskGib"
        host
        :available="{ cpu: state.prepared.hardware.vcpu, ram: state.prepared.hardware.ramGib, disk: state.prepared.hardware.diskGib }"
      />
    </div>
    <div
      v-else-if="state.inspection"
      class="flex flex-col gap-3 text-xs"
    >
      <div class="set-tile flex flex-col gap-2 p-4">
        <span class="break-all font-medium">{{ endpoint.address }}<template v-if="endpoint.port"> · {{ endpoint.port }}</template> · {{ state.inspection.algorithm }}</span>
        <code class="break-all">{{ state.inspection.fingerprintSha256 }}</code>
        <p
          v-if="!credentials.confirmedFingerprintSha256"
          class="set-desc"
        >
          {{ tt('First connection to this host. Check the fingerprint with its owner before connecting. A mismatch could mean someone is intercepting the connection.') }}
        </p>
      </div>
      <div
        v-if="credentials.confirmedFingerprintSha256"
        class="set-tile grid gap-3 p-4 sm:grid-cols-2"
      >
        <label class="dialog-field">
          {{ tt('SSH username') }}
          <UiInput
            v-model="credentials.username"
            disabled
            size="regular"
            autocomplete="off"
          />
        </label>
        <label class="dialog-field">
          {{ tt('SSH password') }}
          <UiInput
            v-model="credentials.password"
            :disabled="busy"
            type="password"
            size="regular"
            autocomplete="new-password"
          />
        </label>
      </div>
    </div>
    <template v-else>
      <UiSettingsRow
        v-if="registration && !installing"
        :for="`${formId}-name`"
        :label="tt('Host name')"
        :description="tt('This name appears in the host list.')"
      >
        <UiInput
          :id="`${formId}-name`"
          v-model="registration.name"
          :disabled="busy"
          class="w-full shrink-0 sm:w-48"
          size="regular"
        />
      </UiSettingsRow>
      <UiSettingsRow
        v-if="registration && !installing"
        :label="tt('Engine')"
      >
        <template #description>
          <span
            :id="`${formId}-engine-hint`"
            class="set-desc"
          >{{ tt('The engine runs and isolates instances on this host.') }}</span>
        </template>
        <div class="w-full shrink-0 sm:w-48">
          <UiSelect
            v-model="credentials.engineId"
            :disabled="busy"
            :options="engines"
            :aria-label="tt('Engine')"
            :aria-describedby="`${formId}-engine-hint`"
          />
        </div>
      </UiSettingsRow>
      <UiSettingsRow
        :for="`${formId}-address`"
        :label="tt('Host address')"
        :description="installing ? tt('Enter the address of this server. Harness must be able to reach SSH and TCP port 9443.') : tt('Enter a hostname or IP address without a port.')"
      >
        <UiInput
          :id="`${formId}-address`"
          v-model="endpoint.address"
          :disabled="busy || !!removing?.address"
          class="w-full shrink-0 sm:w-48"
          size="regular"
          placeholder="host.example.com"
        />
      </UiSettingsRow>
      <UiSettingsRow
        :for="`${formId}-port`"
        :label="tt('SSH port')"
        :description="tt('Leave blank to use port 22.')"
      >
        <UiInput
          :id="`${formId}-port`"
          v-model="state.port"
          :disabled="busy"
          class="w-full shrink-0 sm:w-48"
          type="number"
          size="regular"
          placeholder="22"
          min="1"
          max="65535"
        />
      </UiSettingsRow>
    </template>
    <template #footer>
      <UiButton
        size="md"
        :disabled="busy"
        @click="methods.close"
      >
        {{ tt('Cancel') }}
      </UiButton>
      <UiButton
        size="md"
        :disabled="busy || (!!removal && !!credentials.confirmedFingerprintSha256 && !credentials.password)"
        variant="primary"
        @click="methods.connect"
      >
        {{ action }}
      </UiButton>
    </template>
  </SettingsAddDialog>
  <SettingsAddDialog
    v-if="draft?.limits && selected"
    :title="selected.name"
    :busy="busy"
    :error="state.review ? undefined : editError"
    @close="methods.close"
  >
    <div class="flex flex-col gap-3">
      <div class="set-tile flex items-center justify-between p-4 text-xs">
        <span class="text-muted">{{ tt('Engine') }}</span>
        {{ cloud.engineName(selected.engineId) }}
      </div>
      <UiSettingsRow
        v-if="selected.thisServer && !selected.online && selected.canInstall"
        :label="tt('Hypervisor')"
        :description="tt('Install Hypervisor to run cloud machines on this server. Requires root SSH access to Debian or Ubuntu on AMD64.')"
        variant="wide"
      >
        <UiButton
          size="md"
          :disabled="busy || localSetup"
          @click="methods.add(selected)"
        >
          {{ tt('Install') }}
        </UiButton>
      </UiSettingsRow>
      <p
        v-else-if="!selected.online"
        class="set-desc"
      >
        {{ tt('Offline') }}
      </p>
      <UiSettingsRow
        :for="`${formId}-edit-name`"
        :label="tt('Host name')"
        :description="tt('This name appears in the host list.')"
      >
        <UiInput
          :id="`${formId}-edit-name`"
          v-model="draft.name"
          :disabled="busy"
          :maxlength="128"
          class="w-full shrink-0 sm:w-48"
          size="regular"
        />
      </UiSettingsRow>
      <UiSettingsToggle
        v-if="selected.online"
        v-model="draft.enable"
        :label="tt('Allow cloud machines')"
        :description="tt('Instances can only move to enabled hosts with the same engine. If any instance cannot move, this host stays enabled.')"
        :disabled="busy"
      />
      <SettingsCloudLimits
        v-if="selected.online && selected.hardware"
        v-model:cpu="draft.limits.vcpu"
        v-model:ram="draft.limits.ramGib"
        v-model:disk="draft.limits.diskGib"
        host
        :available="{ cpu: selected.hardware.vcpu, ram: selected.hardware.ramGib, disk: selected.hardware.diskGib }"
      />
      <UiSettingsRow
        v-if="!selected.canInstall && (selected.online || selected.hardware?.vcpu)"
        :label="tt('Uninstall Hypervisor')"
        :description="selected.canRemove ? tt('Remove the service and its credentials from this host.') : tt('Move or delete all machines and wait for active operations to finish first.')"
        variant="wide"
      >
        <UiButton
          tone="danger"
          size="md"
          :disabled="busy || !selected.canRemove || selected.revision !== draft.revision"
          @click="methods.remove(selected)"
        >
          {{ tt('Uninstall') }}
        </UiButton>
      </UiSettingsRow>
    </div>
    <template #footer>
      <UiButton
        size="md"
        :disabled="busy"
        @click="methods.close"
      >
        {{ tt('Cancel') }}
      </UiButton>
      <UiButton
        :disabled="busy || !canSave"
        size="md"
        variant="primary"
        @click="methods.save"
      >
        {{ busy ? tt('Saving…') : tt('Save changes') }}
      </UiButton>
    </template>
  </SettingsAddDialog>
  <SettingsAddDialog
    v-if="state.review && selected && draft"
    :title="tt('Disable host')"
    :busy="busy"
    :error="state.review.plan ? editError : tt('No compatible host has enough capacity. All machines will stay on this host.')"
    @close="methods.back"
  >
    <p class="set-desc">
      {{ state.review.moves.length ? tt('Review the proposed moves before disabling this host.') : tt('This host will stop accepting new machines.') }}
    </p>
    <div
      v-for="move in state.review.moves"
      :key="move.instanceId"
      class="set-row"
    >
      <span class="set-label">{{ move.instanceName }}</span>
      <span
        class="text-sm"
        :class="move.destinationHostId ? 'text-strong' : 'text-bad'"
      >{{ move.destinationHostId ? move.destinationHostName : tt('No available host') }}</span>
    </div>
    <template #footer>
      <UiButton
        size="md"
        :disabled="busy"
        @click="methods.back"
      >
        {{ tt('Cancel') }}
      </UiButton>
      <UiButton
        size="md"
        :disabled="busy || !state.review.plan?.id || selected.revision !== draft.revision"
        variant="primary"
        @click="methods.save"
      >
        {{ state.review.moves.length ? tt('Move and disable') : tt('Disable host') }}
      </UiButton>
    </template>
  </SettingsAddDialog>
</template>
