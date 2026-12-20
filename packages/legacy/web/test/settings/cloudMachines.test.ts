import { effectScope, type EffectScope, nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useCloudMachines } from '~/composables/settings/useCloudMachines'
import { createInstanceStore, deferLimits } from '../fixtures/settings/cloudInstances'

let cloud: ReturnType<typeof createInstanceStore>
let scope: EffectScope
let ui: ReturnType<typeof useCloudMachines>
vi.mock('~/stores/cloud.store', () => ({ useCloudStore: () => cloud }))

describe('Cloud instance requests', () => {
  beforeEach(() => {
    cloud = createInstanceStore()
    scope = effectScope()
    ui = scope.run(useCloudMachines)!
  })

  afterEach(() => {
    scope.stop()
    vi.useRealTimers()
  })

  it('uses server suggestions and leaves host and engine selection to the server', async () => {
    await ui.edit()
    expect(cloud.limits).toHaveBeenCalled()
    expect(cloud.loadTargets).toHaveBeenCalled()
    const draft = ui.draft.value!
    expect(draft.imageId).toBe('debian-12')
    expect(draft.allowInternet).toBe(true)
    expect(draft.limits).toMatchObject({ vcpu: 2, ramGib: 4, diskGib: 32 })
    draft.name = 'Build'
    draft.softwareIds.push('rust')
    draft.access!.userIds.push('u-1')
    draft.access!.groupIds.push('g-1')
    await ui.save()
    expect(cloud.create).toHaveBeenCalledOnce()
    const request = cloud.create.mock.calls[0]![0]
    expect(request).toMatchObject({
      requestId: expect.any(String), name: 'Build', imageId: 'debian-12', softwareIds: ['rust'],
      access: { userIds: ['u-1'], groupIds: ['g-1'] }
    })
    expect(request.requestId).toBeTruthy()
    expect(request).not.toHaveProperty('hostId')
    expect(request).not.toHaveProperty('engineId')
    expect(ui.draft.value).toBeUndefined()
    expect(cloud.instances).toHaveLength(1)
  })

  it('defaults older instance snapshots to online without patching absent fields', async () => {
    cloud.instances[0]!.allowInternet = undefined
    await ui.open('instance-1')
    await ui.edit()
    expect(ui.draft.value!.allowInternet).toBe(true)
    ui.draft.value!.name = 'renamed'
    await ui.save()
    expect(cloud.update.mock.calls[0]![0].changes?.allowInternet).toBeUndefined()
  })

  it('preserves explicit offline edits and rotates the request ID', async () => {
    await ui.open('instance-1')
    await ui.edit()
    const draft = ui.draft.value!
    draft.softwareIds.push('rust')
    expect(ui.softwareLocked.value).toBe(false)
    const initial = draft.requestId
    draft.allowInternet = false
    expect(draft.requestId).not.toBe(initial)
    expect(ui.pendingOffline.value).toBe(true)
    await ui.save()
    expect(cloud.update).not.toHaveBeenCalled()
    draft.softwareIds.pop()
    await ui.save()
    expect(cloud.update.mock.calls[0]![0].changes?.allowInternet).toBe(false)
    expect(ui.current.value!.allowInternet).toBe(true)
  })

  it('requires saving internet access before installing additions on an existing disk', async () => {
    cloud.instances[0]!.allowInternet = false
    await ui.open('instance-1')
    await ui.edit()
    const draft = ui.draft.value!
    expect(draft.allowInternet).toBe(false)
    draft.allowInternet = true
    expect(ui.softwareLocked.value).toBe(true)
    await ui.save()
    expect(cloud.update.mock.calls[0]![0].changes?.allowInternet).toBe(true)
    cloud.instances[0]!.allowInternet = true
    await ui.edit()
    expect(ui.softwareLocked.value).toBe(false)
    ui.draft.value!.softwareIds.push('rust')
    await ui.save()
    expect(cloud.update.mock.calls[1]![0].changes?.allowInternet).toBeUndefined()
  })

  it('allows offline provisioning of software on a fresh replacement disk', async () => {
    cloud.instances[0]!.allowInternet = false
    await ui.open('instance-1')
    await ui.edit()
    ui.draft.value!.imageId = 'debian-13'
    expect(ui.softwareLocked.value).toBe(false)
    ui.draft.value!.softwareIds.push('rust')
    await ui.save()
    expect(cloud.planReinstall.mock.calls[0]![0].changes?.addSoftwareIds).toEqual(['rust'])
    expect(cloud.planReinstall.mock.calls[0]![0].changes?.allowInternet).toBeUndefined()
  })

  it('edits a copy of nested limits, software and access', async () => {
    await ui.open('instance-1')
    await ui.edit()
    const draft = ui.draft.value!
    draft.limits!.vcpu = 7
    draft.access!.userIds.splice(0)
    draft.softwareIds.push('rust')
    ui.cancel()
    expect(ui.current.value).toMatchObject({
      limits: { vcpu: 2 }, access: { userIds: ['u-1'] }, installedSoftwareIds: ['docker', 'python']
    })
    expect(cloud.update).not.toHaveBeenCalled()
  })

  it('sends additions only and preserves an explicit empty assignment', async () => {
    await ui.open('instance-1')
    await ui.edit()
    const draft = ui.draft.value!
    draft.access!.userIds.splice(0)
    draft.access!.groupIds.splice(0)
    draft.softwareIds.push('rust')
    vi.useFakeTimers()
    draft.limits!.diskGib = 64
    await vi.runAllTimersAsync()
    await ui.save()
    expect(cloud.update).toHaveBeenCalledOnce()
    expect(cloud.update.mock.calls[0]![0]).toMatchObject({
      instanceId: 'instance-1', revision: 'rev-1', requestId: expect.any(String),
      changes: { addSoftwareIds: ['rust'], limits: { diskGib: 64 }, access: { userIds: [], groupIds: [] } }
    })
    expect(ui.current.value?.limits?.diskGib).toBe(32)
  })

  it('requires the instance name before sending a versioned delete', async () => {
    await ui.open('instance-1')
    ui.confirmDelete()
    ui.state.value.confirmation = 'wrong'
    await ui.remove()
    expect(cloud.remove).not.toHaveBeenCalled()
    ui.state.value.confirmation = 'demo-web'
    await ui.remove()
    expect(cloud.remove.mock.calls[0]![0]).toMatchObject({ instanceId: 'instance-1', revision: 'rev-1', requestId: expect.any(String) })
  })

  it('releases the metrics stream when leaving the dashboard', async () => {
    await ui.open('instance-1')
    expect(cloud.watchMetrics).toHaveBeenCalledWith('instance-1')
    ui.close()
    await nextTick()
    expect(cloud.stop).toHaveBeenCalledOnce()
  })

  it('keeps the draft and presents the error if admission fails', async () => {
    await ui.edit()
    ui.draft.value!.name = 'Build'
    cloud.create.mockRejectedValueOnce(new Error('No ready host'))
    await ui.save()
    expect(ui.state.value.error).toContain('No ready host')
    expect(ui.draft.value?.name).toBe('Build')
  })

  it('blocks stale edits and deletion when the instance revision changes', async () => {
    await ui.open('instance-1')
    await ui.edit()
    ui.draft.value!.name = 'renamed'
    cloud.instances[0]!.revision = 'rev-2'
    await ui.save()
    expect(ui.stale.value).toBe(true)
    expect(cloud.update).not.toHaveBeenCalled()
    ui.cancel()
    ui.confirmDelete()
    ui.state.value.confirmation = 'demo-web'
    cloud.instances[0]!.revision = 'rev-3'
    await ui.remove()
    expect(cloud.remove).not.toHaveBeenCalled()
  })

  it('drops the open editor and metrics subscription on access revocation', async () => {
    await ui.open('instance-1')
    await ui.edit()
    cloud.instances = []
    await nextTick()
    expect(ui.draft.value).toBeUndefined()
    expect(ui.current.value).toBeUndefined()
    expect(cloud.stop).toHaveBeenCalledOnce()
  })

  it('prevents edits and deletion for a user with usage access only', async () => {
    cloud.canCreate = false
    cloud.instances[0]!.canEdit = false
    cloud.instances[0]!.canDelete = false
    await ui.edit()
    expect(ui.draft.value).toBeUndefined()
    await ui.open('instance-1')
    await ui.edit()
    ui.confirmDelete()
    expect(cloud.loadTargets).not.toHaveBeenCalled()
    expect(cloud.limits).not.toHaveBeenCalled()
    expect(ui.state.value.deleting).toBeUndefined()
    expect(cloud.watchMetrics).toHaveBeenCalledWith('instance-1')
  })

  it('ignores stale resource checks after another slider change', async () => {
    await ui.edit()
    const pending = deferLimits()
    cloud.limits.mockReturnValueOnce(pending.response)
    const draft = ui.draft.value!
    draft.name = 'Build'
    vi.useFakeTimers()
    draft.limits!.vcpu = 8
    draft.limits!.vcpu = 10
    expect(cloud.limits).toHaveBeenCalledOnce()
    await vi.runAllTimersAsync()
    expect(ui.canSave.value).toBe(false)
    draft.limits!.vcpu = 6
    await vi.runAllTimersAsync()
    expect(cloud.limits.mock.calls[1]![0].requested).toMatchObject({ vcpu: 10, ramGib: 4, diskGib: 32 })
    expect(cloud.limits.mock.calls[2]![0].requested).toMatchObject({ vcpu: 6, ramGib: 4, diskGib: 32 })
    pending.rejectPlacement()
    await pending.response
    expect(ui.canSave.value).toBe(true)
    expect(ui.state.value.error).toBeUndefined()
  })

  it('keeps a request ID across retries but rotates it for a changed payload', async () => {
    await ui.edit()
    ui.draft.value!.name = 'Build'
    await nextTick()
    cloud.create.mockRejectedValueOnce(new Error('Disconnected')).mockRejectedValueOnce(new Error('Disconnected'))
    await ui.save()
    await ui.save()
    const first = cloud.create.mock.calls[0]![0].requestId
    expect(cloud.create.mock.calls[1]![0].requestId).toBe(first)
    ui.draft.value!.name = 'Build 2'
    await nextTick()
    await ui.save()
    expect(cloud.create.mock.calls[2]![0].requestId).not.toBe(first)
  })

  it('binds an image change and additional software to the reviewed plan', async () => {
    await ui.open('instance-1')
    await ui.edit()
    ui.draft.value!.softwareIds.push('rust')
    ui.draft.value!.imageId = 'debian-13'
    await ui.save()
    expect(cloud.planReinstall.mock.calls[0]![0]).toMatchObject({
      instanceId: 'instance-1', revision: 'rev-1', imageId: 'debian-13', changes: { addSoftwareIds: ['rust'] }
    })
    expect(cloud.update).not.toHaveBeenCalled()
    expect(ui.state.value.review?.softwareIds).toEqual(['docker', 'python', 'rust'])
    await ui.confirmReinstall()
    expect(cloud.confirmPlan).not.toHaveBeenCalled()
    ui.state.value.confirmation = 'demo-web'
    await ui.confirmReinstall()
    expect(cloud.confirmPlan.mock.calls[0]![0]).toMatchObject({
      requestId: expect.any(String), confirmation: { case: 'eraseAndReinstallPlanId', value: 'plan-1' }
    })
    expect(ui.draft.value).toBeUndefined()
  })

  it('refuses expired and stale plans and invalidates the review when the draft changes', async () => {
    await ui.open('instance-1')
    await ui.edit()
    ui.draft.value!.imageId = 'debian-13'
    await ui.save()
    ui.state.value.confirmation = 'demo-web'
    ui.state.value.review!.plan!.expiresAt = new Date(0).toISOString()
    await ui.confirmReinstall()
    expect(ui.state.value.review).toBeUndefined()
    expect(ui.state.value.error).toContain('expired')
    await ui.save()
    ui.draft.value!.name = 'Edited'
    expect(ui.state.value.review).toBeUndefined()
    await ui.save()
    ui.state.value.confirmation = 'demo-web'
    cloud.instances[0]!.revision = 'rev-2'
    await ui.confirmReinstall()
    expect(cloud.confirmPlan).not.toHaveBeenCalled()
  })

  it('blocks reinstall when the target cannot install an existing package', async () => {
    cloud.catalog.software[0]!.imageIds = ['debian-12']
    await ui.open('instance-1')
    await ui.edit()
    ui.draft.value!.imageId = 'debian-13'
    expect(ui.incompatible.value).toEqual(['docker'])
    await ui.save()
    expect(cloud.planReinstall).not.toHaveBeenCalled()
    expect(ui.draft.value!.softwareIds).toContain('docker')
  })
})
