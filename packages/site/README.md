# Harness site

Run `pnpm build` in this directory and publish `.output/public` as one release. Running `nuxt generate` alone skips the critical CSS pass, compression, hosting rules and final checks.

## Static hosting

- Keep the previous release live until the build checks pass. Serve directory indexes for the guides under `/docs`.
- The generated `_headers` file targets static hosts that support path-based header rules. On other hosts, map its rules into the proxy configuration. Serve HTML with private 30-second caching and conditional requests using the host’s ETags. Only fingerprinted files get immutable caching. Keep the Nuxt build pointer revalidatable.
- Preserve both Link hints for each page. Hosts with 103 Early Hints support can send the stylesheet and font hints before the HTML. The page also works without early hints.
- Enable precompressed file negotiation on the host. Prefer Brotli, then gzip, then the original file according to Accept-Encoding. Preserve the original content type, set Content-Encoding for compressed responses and vary by Accept-Encoding. Hosts with automatic edge compression can serve the original files directly.

After deployment, check the negotiated headers for the homepage, a guide and a fingerprinted asset. Verify that a conditional request with the current ETag returns 304. HTTP/3 and 103 responses depend on the serving proxy.
