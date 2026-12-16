/**
 * Picks the client address: the socket peer, or with HARNESS_TRUST_PROXY=true the address the
 * nearest proxy appended to X-Forwarded-For (its rightmost entry; left entries are client-controlled).
 * @param socketIp Address observed by the server.
 * @param forwardedFor Forwarding header sent with the request.
 * @returns The resolved peer address, or an empty string if absent.
 */
export function clientIp(socketIp: string | undefined, forwardedFor: string | null | undefined): string {
  if (process.env.HARNESS_TRUST_PROXY === "true" && forwardedFor) {
    const parts = forwardedFor.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length) return parts[parts.length - 1]!;
  }
  return socketIp ?? "";
}
