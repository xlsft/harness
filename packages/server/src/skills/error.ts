/** Domain failure mapped to a Connect status at the RPC boundary. */
export class SkillSearchError extends Error {
  constructor(
    message: string,
    readonly kind: "unavailable" | "not_found" | "invalid",
  ) {
    super(message);
  }
}
