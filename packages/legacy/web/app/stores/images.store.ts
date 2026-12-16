import { defineStore } from 'pinia'
import { ImageService, type ImageModel, type ImagePricing } from '~/gen/harness/llm/v1/images_pb'
import { ProviderScope } from '~/gen/harness/llm/v1/providers_pb'
import type { AddImageModelInput, ImageModelPatch, ImageModelView, ImagePricingView, ImageSettingsView } from '~/lib/images/types'
import { useSessionClient } from '~/lib/session/client'

function pricingView(p: ImagePricing | undefined): ImagePricingView | null {
  return p ? { perImage: p.perImage, input: p.input, output: p.output } : null
}

function imageModelView(m: ImageModel): ImageModelView {
  return {
    id: m.id,
    name: m.displayName || m.id,
    providerId: m.providerId,
    providerName: m.providerName,
    upstreamModel: m.upstreamModel,
    api: m.imageApi,
    edits: m.edits,
    roles: m.roles,
    enabled: m.enabled,
    editable: m.editable,
    rateCard: m.rateCard,
    pricing: pricingView(m.pricing),
    personal: m.personal,
    usable: m.usable
  }
}

/** Owns image catalog requests and translates editor changes into protobuf presence. */
export const useImagesStore = defineStore('images', () => {
  const { client, connected } = useSessionClient()
  const service = () => client().rpc(ImageService)

  const methods = {
    async settings(): Promise<ImageSettingsView> {
      const r = await service().getImageSettings({})
      return {
        models: r.models.map(imageModelView),
        providers: r.providers.map(p => ({ id: p.id, name: p.displayName || p.id, personal: p.scope === ProviderScope.PERSONAL, api: p.imageApi })),
        defaultModel: r.defaultModel,
        canManage: r.canManage,
        roles: r.roles
      }
    },
    async setDefault(modelId: string) {
      return (await service().setImageDefault({ modelId })).defaultModel
    },
    async add(input: AddImageModelInput) {
      const r = await service().addImageModel({ providerId: input.providerId, upstreamModel: input.upstreamModel, id: input.id ?? '', displayName: input.name ?? '', roles: input.roles ?? [], pricing: input.pricing })
      return imageModelView(r.model!)
    },
    async update(modelId: string, patch: ImageModelPatch) {
      const r = await service().updateImageModel({
        modelId,
        displayName: patch.name,
        enabled: patch.enabled,
        roles: patch.roles ? { roles: patch.roles } : undefined,
        pricing: patch.pricing ?? undefined,
        clearPricing: patch.pricing === null
      })
      return imageModelView(r.model!)
    },
    async remove(modelId: string) {
      await service().removeImageModel({ modelId })
    }
  }

  return { connected, ...methods }
})
