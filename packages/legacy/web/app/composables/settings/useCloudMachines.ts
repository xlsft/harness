import { clone, create, equals } from '@bufbuild/protobuf'
import { computed, ref, watch } from 'vue'
import {
  CreateInstanceRequestSchema, InstanceAccessSchema, ResourcesSchema,
  type CreateInstanceRequest, type GetInstanceLimitsResponse, type Instance, type PlanReinstallResponse
} from '~/gen/harness/cloud/v1/cloud_pb'
import { useCloudStore } from '~/stores/cloud.store'
import { tt } from '~~/modules/locales/runtime'

const LIMITS_DEBOUNCE_MS = 150

/** @returns An isolated instance editor and dashboard bound to the active CloudService. */
export function useCloudMachines() {
  const cloud = useCloudStore()
  const state = ref<{
    id?: string
    revision?: string
    deleting?: string
    review?: PlanReinstallResponse
    confirmation?: string
    loading?: boolean
    checking?: boolean
    saving?: boolean
    error?: string
    bounds?: GetInstanceLimitsResponse
  }>({})
  const draft = ref<CreateInstanceRequest>()
  const current = computed<Instance | undefined>(() => cloud.instances.find(item => item.id === state.value.id))
  const images = computed(() => cloud.catalog?.images.filter(item => item.available).map(item => ({ label: item.name, value: item.id })) ?? [])
  const reinstall = computed<boolean>(() => !!current.value && !!draft.value && current.value.imageId !== draft.value.imageId)
  const softwareLocked = computed<boolean>(() => !!current.value && !reinstall.value
    && (current.value.allowInternet === false || draft.value?.allowInternet === false))
  const pendingOffline = computed<boolean>(() => softwareLocked.value && !!draft.value?.softwareIds.some(id =>
    !current.value?.installedSoftwareIds.includes(id)
  ))
  const packages = computed(() => cloud.catalog?.software.filter(item =>
    item.available && draft.value && item.imageIds.includes(draft.value.imageId)
  ) ?? [])
  const incompatible = computed<string[]>(() => draft.value?.softwareIds.filter(id =>
    (reinstall.value || !current.value?.installedSoftwareIds.includes(id)) && !packages.value.some(item => item.id === id)
  ) ?? [])
  const available = computed(() => {
    const max = state.value.bounds?.maximum
    return max ? { cpu: max.vcpu, ram: max.ramGib, disk: max.diskGib } : undefined
  })
  const stale = computed<boolean>(() => !!state.value.revision && state.value.revision !== current.value?.revision)
  const busy = computed<boolean>(() => !!(state.value.saving || cloud.busy))
  const canSave = computed<boolean>(() => {
    const item = draft.value
    if (!item?.name.trim() || !cloud.connected || busy.value || state.value.checking || stale.value || !state.value.bounds?.fits) return false
    if (incompatible.value.length || state.value.review || pendingOffline.value) return false
    if ((!state.value.id || reinstall.value) && !images.value.some(image => image.value === item.imageId)) return false
    if (!state.value.id) return cloud.canCreate
    return !!current.value?.canEdit && !!current.value.access
  })
  const canConfirm = computed<boolean>(() => !!state.value.review?.plan?.id && !!current.value?.canEdit
    && !!current.value.access && state.value.confirmation === current.value.name && reinstall.value
    && cloud.connected && !busy.value && !stale.value && !incompatible.value.length)
  let check = 0

  const methods = {
    close() {
      check++
      draft.value = undefined
      state.value = {}
    },
    cancel() {
      if (state.value.review) {
        state.value.review = undefined
        state.value.confirmation = undefined
        state.value.error = undefined
        return
      }
      const id = state.value.id
      methods.close()
      state.value = { id }
    },
    async open(id: string) {
      methods.close()
      state.value = { id }
      const dialog = state.value
      if (!current.value?.canEdit) return
      try {
        await cloud.loadTargets()
      } catch (cause) {
        if (state.value === dialog) dialog.error = cloud.message(cause)
      }
    },
    async edit() {
      const item = current.value
      if (!cloud.connected || busy.value || state.value.loading || (item ? !item.canEdit || !item.access : !cloud.canCreate || !!state.value.id)) return
      state.value = { id: item?.id, revision: item?.revision, loading: true }
      const dialog = state.value
      try {
        const [bounds] = await Promise.all([cloud.limits({ instanceId: item?.id }), cloud.loadTargets()])
        if (state.value !== dialog || stale.value) return
        if (!bounds.fits || !bounds.suggested || !bounds.maximum) {
          dialog.error = tt('No host has room for another machine. Check the Hosts tab or reduce existing limits.')
          return
        }
        dialog.bounds = bounds
        draft.value = create(CreateInstanceRequestSchema, {
          requestId: crypto.randomUUID(),
          name: item?.name,
          allowInternet: item?.allowInternet ?? true,
          imageId: item?.imageId ?? images.value[0]?.value,
          limits: clone(ResourcesSchema, item?.limits ?? bounds.suggested),
          softwareIds: [...(item?.installedSoftwareIds ?? [])],
          access: item?.access ? clone(InstanceAccessSchema, item.access) : {}
        })
      } catch (cause) {
        if (state.value === dialog) dialog.error = cloud.message(cause)
      } finally {
        dialog.loading = undefined
      }
    },
    async checkLimits() {
      const request = draft.value
      if (!request?.limits) return
      const counter = ++check
      const dialog = state.value
      dialog.checking = true
      dialog.error = undefined
      try {
        const bounds = await cloud.limits({ instanceId: dialog.id, requested: clone(ResourcesSchema, request.limits) })
        if (counter !== check) return
        dialog.bounds = bounds
        if (!bounds.fits) dialog.error = tt('Choose limits within the available capacity.')
      } catch (cause) {
        if (counter === check) {
          dialog.bounds = undefined
          dialog.error = cloud.message(cause)
        }
      } finally {
        if (counter === check) dialog.checking = undefined
      }
    },
    async confirmReinstall() {
      const dialog = state.value
      const plan = dialog.review?.plan
      if (!plan || !canConfirm.value || !draft.value) return
      if (!(Date.parse(plan.expiresAt) > Date.now())) {
        methods.cancel()
        dialog.error = tt('The reinstall plan has expired. Review it again.')
        return
      }
      dialog.saving = true
      dialog.error = undefined
      try {
        await cloud.confirmPlan({
          requestId: draft.value.requestId,
          confirmation: { case: 'eraseAndReinstallPlanId', value: plan.id }
        })
        if (state.value === dialog) {
          dialog.review = undefined
          methods.cancel()
        }
      } catch (cause) {
        if (state.value === dialog) dialog.error = cloud.message(cause)
      } finally {
        dialog.saving = undefined
      }
    },
    async save() {
      const request = draft.value
      const item = current.value
      if (!request?.limits || !request.access || !canSave.value) return
      const dialog = state.value
      dialog.saving = true
      dialog.error = undefined
      try {
        const name = request.name.trim()
        if (item) {
          const changes = {
            name: item.name === name ? undefined : name,
            allowInternet: (item.allowInternet ?? true) === request.allowInternet ? undefined : request.allowInternet,
            limits: item.limits && equals(ResourcesSchema, item.limits, request.limits) ? undefined : clone(ResourcesSchema, request.limits),
            access: item.access && equals(InstanceAccessSchema, item.access, request.access) ? undefined : clone(InstanceAccessSchema, request.access),
            addSoftwareIds: request.softwareIds.filter(id => !item.installedSoftwareIds.includes(id))
          }
          if (reinstall.value) {
            const requestId = request.requestId
            const review = await cloud.planReinstall({
              instanceId: item.id, revision: item.revision, imageId: request.imageId, changes
            })
            if (state.value !== dialog || request.requestId !== requestId || stale.value) return
            if (!review.plan?.id || review.currentImageId !== item.imageId || review.targetImageId !== request.imageId) {
              dialog.error = tt('Settings changed. Reload and try again.')
              return
            }
            request.requestId = crypto.randomUUID()
            dialog.review = review
            return
          }
          await cloud.update({ requestId: request.requestId, instanceId: item.id, revision: item.revision, changes })
        } else {
          await cloud.create({ ...clone(CreateInstanceRequestSchema, request), name })
        }
        if (state.value === dialog) methods.cancel()
      } catch (cause) {
        if (state.value === dialog) dialog.error = cloud.message(cause)
      } finally {
        dialog.saving = undefined
      }
    },
    confirmDelete() {
      const item = current.value
      if (!item?.canDelete || busy.value) return
      state.value = { id: item.id, revision: item.revision, deleting: crypto.randomUUID() }
    },
    async remove() {
      const dialog = state.value
      const item = current.value
      if (!item?.canDelete || !dialog.deleting || dialog.confirmation !== item.name || stale.value || busy.value || !cloud.connected) return
      dialog.saving = true
      dialog.error = undefined
      try {
        await cloud.remove({ requestId: dialog.deleting, instanceId: item.id, revision: item.revision })
        if (state.value === dialog) methods.close()
      } catch (cause) {
        if (state.value === dialog) dialog.error = cloud.message(cause)
      } finally {
        dialog.saving = undefined
      }
    }
  }

  watch(() => current.value?.id, (id, _, cleanup) => {
    if (id && cloud.connected) cleanup(cloud.watchMetrics(id))
  })
  watch(() => [cloud.connected, current.value, cloud.canCreate] as const, ([connected, item, canCreate]) => {
    if (!connected || (state.value.id && !item) || (!state.value.id && !canCreate)) methods.close()
    else if ((state.value.deleting && !item?.canDelete) || (state.value.revision && !state.value.deleting && (!item?.canEdit || !item.access))) {
      state.value.review = undefined
      methods.cancel()
    }
  }, { flush: 'sync' })
  watch(() => draft.value && [draft.value.name, draft.value.imageId, draft.value.allowInternet, draft.value.access, draft.value.limits, draft.value.softwareIds], (value, previous) => {
    if (!value || !previous || !draft.value) return
    if (state.value.review) methods.cancel()
    draft.value.requestId = crypto.randomUUID()
  }, { deep: true, flush: 'sync' })
  watch(() => draft.value?.imageId, (id, previous) => {
    if (!id || !previous || !draft.value) return
    draft.value.softwareIds = draft.value.softwareIds.filter(softwareId =>
      current.value?.installedSoftwareIds.includes(softwareId) || packages.value.some(item => item.id === softwareId)
    )
  }, { flush: 'sync' })
  watch(() => draft.value?.limits, (value, previous, cleanup) => {
    if (!value || !previous) return
    check++
    state.value.checking = true
    state.value.error = undefined
    const timer = setTimeout(() => void methods.checkLimits(), LIMITS_DEBOUNCE_MS)
    cleanup(() => clearTimeout(timer))
  }, { deep: true, flush: 'sync' })
  return { cloud, state, current, draft, images, packages, incompatible, reinstall, softwareLocked, pendingOffline, available, stale, busy, canSave, canConfirm, ...methods }
}
