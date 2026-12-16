import type { AddImageModelRequest, GetImageSettingsResponse, ImageModel, ImagePricing, ImageProvider, RoleList, UpdateImageModelRequest } from '~/gen/harness/llm/v1/images_pb'
import type { MessageFields } from '~~/modules/rpc/runtime/fields'

/** Pricing for generation and editing in the image catalog. */
export type ImagePricingView = MessageFields<ImagePricing>

/** Model fields with presentation labels and a nullable price editor. */
export type ImageModelView = Omit<MessageFields<ImageModel>, 'displayName' | 'imageApi' | 'pricing'> & {
  name: ImageModel['displayName']
  api: ImageModel['imageApi']
  pricing: ImagePricingView | null
}

/** Provider choices expose a personal flag derived from the server scope. */
export type ImageProviderView = Pick<ImageProvider, 'id'> & {
  name: ImageProvider['displayName']
  api: ImageProvider['imageApi']
  personal: boolean
}

/** Settings retain the server default, access decision and roles. */
export type ImageSettingsView = Omit<MessageFields<GetImageSettingsResponse>, 'models' | 'providers'> & {
  models: ImageModelView[]
  providers: ImageProviderView[]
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

const API_LABELS: Record<string, string> = { openai: 'OpenAI images API', gemini: 'Gemini API', imagen: 'Imagen', openrouter: 'OpenRouter' }
/** @returns The display label or the original identifier for an unknown API. */
export const imageApiLabel = (api: string) => API_LABELS[api] ?? api
