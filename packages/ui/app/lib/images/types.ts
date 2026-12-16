// ImagesApi: what Settings > Images needs from harness.llm.v1.ImageService (docs/design/images.md). The server decides
// who may see and change what; the views carry its answers (usable, editable, canManage).

import type { AddImageModelRequest, ImagePricing, RoleList, UpdateImageModelRequest } from '~/gen/harness/llm/v1/images_pb'
import type { MessageFields } from '~~/modules/rpc/runtime/fields'

/** Pricing for generation and editing in the image catalog. */
export type ImagePricingView = MessageFields<ImagePricing>

export interface ImageModelView {
  id: string
  name: string
  providerId: string
  providerName: string
  upstreamModel: string
  // 'openai', 'gemini', 'imagen' or 'openrouter'.
  api: string
  edits: boolean
  // Global models, admins only; empty: everyone.
  roles: string[]
  enabled: boolean
  editable: boolean
  pricing: ImagePricingView | null
  personal: boolean
  usable: boolean
}

export interface ImageProviderView {
  id: string
  name: string
  personal: boolean
  api: string
}

export interface ImageSettingsView {
  models: ImageModelView[]
  providers: ImageProviderView[]
  // The server default ('' none).
  defaultModel: string
  canManage: boolean
  roles: string[]
}

/** The editor requires a provider and upstream model and lets the server supply defaults. */
export type AddImageModelInput = Pick<MessageFields<AddImageModelRequest>, 'providerId' | 'upstreamModel' | 'pricing'>
  & Partial<Pick<AddImageModelRequest, 'id' | 'roles'>>
  & { name?: AddImageModelRequest['displayName'] }

/** Omit pricing to retain it or pass null to clear it. An empty role list allows everyone. */
export type ImageModelPatch = Pick<UpdateImageModelRequest, 'enabled'> & {
  name?: UpdateImageModelRequest['displayName']
  roles?: RoleList['roles']
  pricing?: ImagePricingView | null
}

export interface ImagesApi {
  settings(): Promise<ImageSettingsView>
  setDefault(modelId: string): Promise<string>
  add(input: AddImageModelInput): Promise<ImageModelView>
  update(modelId: string, patch: ImageModelPatch): Promise<ImageModelView>
  remove(modelId: string): Promise<void>
}

const API_LABELS: Record<string, string> = { openai: 'OpenAI images API', gemini: 'Gemini API', imagen: 'Imagen', openrouter: 'OpenRouter' }
export const imageApiLabel = (api: string) => API_LABELS[api] ?? api
