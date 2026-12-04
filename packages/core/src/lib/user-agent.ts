// One product identity on every Node/undici request, including custom dispatchers and redirects.
export const HARNESS_USER_AGENT = "xlsft\\`s harness";

/** Returns plain headers with the product User-Agent enforced and credentials/content headers preserved. */
export function withHarnessUserAgent(headers?: HeadersInit): Record<string, string> {
  const merged = new Headers(headers);
  merged.set("user-agent", HARNESS_USER_AGENT);
  return Object.fromEntries(merged.entries());
}

/** Global-fetch entry point for Node callers that do not need the SSRF provider guard. */
export function harnessFetch(input: string | URL, init: RequestInit = {}): Promise<Response> {
  return fetch(input, { ...init, headers: withHarnessUserAgent(init.headers) });
}
