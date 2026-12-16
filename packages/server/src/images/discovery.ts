import type { ModelCandidate } from "../services/discovery.ts";

/**
 * @param protocol Image connection protocol.
 * @param rows Provider model metadata, before any chat capability inference.
 * @returns Only models that produce images, never vision-only chat models.
 */
export function imageCandidates(protocol: string, rows: unknown[]): ModelCandidate[] {
  const models = new Map<string, ModelCandidate>();
  for (const value of rows) {
    if (!value || typeof value !== "object") continue;
    const row = value as Record<string, unknown>;
    const gemini = protocol === "gemini-images";
    const raw = gemini ? row.name : row.id;
    if (typeof raw !== "string" || !raw.trim()) continue;
    const id = gemini ? raw.replace(/^models\//, "") : raw;
    const architecture = row.architecture as { output_modalities?: unknown } | undefined;
    const output = architecture?.output_modalities ?? row.output_modalities ?? row.outputModalities;
    if (Array.isArray(output)) {
      if (!output.some(item => typeof item === "string" && item.toLowerCase() === "image")) continue;
    } else if (protocol === "openrouter-images") {
      continue;
    } else if (gemini ? !/^(imagen-|gemini-.*-image(?:-|$))/i.test(id) : !/^(gpt-image-|chatgpt-image-|dall-e-|image-|flux[-.])/i.test(id)) {
      continue;
    }
    const label = gemini ? row.displayName : row.name;
    models.set(id, { upstream_model: id, display_name: typeof label === "string" && label.trim() ? label : id, catalog_ids: [] });
  }
  return [...models.values()].sort((a, b) => a.display_name.localeCompare(b.display_name));
}
