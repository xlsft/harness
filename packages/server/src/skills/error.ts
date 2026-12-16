/** Domain failure mapped to a Connect status at the RPC boundary. */
export class SkillSearchError extends Error {
  constructor(
    message: string,
    readonly kind: "not_configured" | "unavailable" | "not_found" | "invalid",
  ) {
    super(message);
  }
}
