import { createRouterTransport } from '@connectrpc/connect'
import { createPinia, setActivePinia } from 'pinia'
import { markRaw } from 'vue'
import { expect, it } from 'vitest'
import { ImageService, type UpdateImageModelRequest } from '~/gen/harness/llm/v1/images_pb'
import { useImagesStore } from '~/stores/images.store'
import { useSessionStore } from '~/stores/session.store'
import { createServiceResolver } from '~~/modules/rpc/runtime/client'
import { MockTransport } from '~~/test/fixtures/transport'

it('distinguishes omitted fields, explicit resets and zero prices on the wire', async () => {
  setActivePinia(createPinia())
  const session = useSessionStore()
  const requests: UpdateImageModelRequest[] = []
  const transport = createRouterTransport(router => {
    router.rpc(ImageService.method.updateImageModel, request => {
      requests.push(request)
      return { model: { id: request.modelId, pricing: request.pricing } }
    })
  })
  session.transport = markRaw(Object.assign(new MockTransport(), { rpc: createServiceResolver(transport) }))
  const images = useImagesStore()
  await images.update('model', { enabled: false })
  await images.update('model', { pricing: null, roles: [] })
  const pricing = { perImage: 0, input: 0, output: 0 }
  const updated = await images.update('model', { pricing })
  expect(requests[0]?.enabled).toBe(false)
  expect(requests[0]?.roles).toBeUndefined()
  expect(requests[0]?.pricing).toBeUndefined()
  expect(requests[0]?.clearPricing).toBe(false)
  expect(requests[1]?.roles?.roles).toEqual([])
  expect(requests[1]?.pricing).toBeUndefined()
  expect(requests[1]?.clearPricing).toBe(true)
  expect(requests[2]?.clearPricing).toBe(false)
  expect(updated.pricing).toEqual(pricing)
  session.$dispose()
})
