import type { ProviderPreset, ProviderProtocol } from "../services/presets.ts";

/** Image protocols available independently of the chat gateway. */
export const IMAGE_PROTOCOLS = [
  { id: "openai-images", group: "image", label: "OpenAI Images", base_url_hint: "https://api.openai.com/v1" },
  { id: "gemini-images", group: "image", label: "Gemini and Imagen", base_url_hint: "https://generativelanguage.googleapis.com/v1beta" },
  { id: "openrouter-images", group: "image", label: "OpenRouter Images", base_url_hint: "https://openrouter.ai/api/v1" },
] as const satisfies readonly ProviderProtocol[];

/** Connections with their own credentials, never inferred from a chat endpoint. */
export const IMAGE_PRESETS: readonly ProviderPreset[] = IMAGE_PROTOCOLS.map(protocol => ({
  id: protocol.id,
  type: protocol.id,
  group: "image",
  display_name: protocol.id === "openai-images" ? "OpenAI (Images)" : protocol.id === "gemini-images" ? "Google Gemini (Images)" : "OpenRouter (Images)",
  description: "Generate images with a dedicated API key.",
  icon: protocol.id.split("-")[0]!,
  base_url: protocol.base_url_hint,
  fields: [{ name: "api_key", label: "API key", required: true }],
  key_url: {
    "openai-images": "https://platform.openai.com/api-keys",
    "gemini-images": "https://aistudio.google.com/apikey",
    "openrouter-images": "https://openrouter.ai/settings/keys",
  }[protocol.id],
  discovers_models: true,
  default_models: [],
}));

/** Resolve historic preset labels without overwriting a custom connection name. */
export function resolveImageName(row: { presetId: string | null; displayName: string | null }) {
  const protocol = IMAGE_PROTOCOLS.find(item => item.id === row.presetId);
  if (!protocol || row.displayName !== protocol.label) return row.displayName;
  return IMAGE_PRESETS.find(item => item.id === protocol.id)?.display_name ?? row.displayName;
}
