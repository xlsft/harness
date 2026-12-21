/** @returns A paginated GitHub release history with a repeated tag and an unpublished draft. */
export function createReleaseHistory(): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    if (String(input).endsWith('page=1')) {
      return Response.json([
        { tag_name: 'v1.1.0', body: 'Too new' },
        { tag_name: 'v1.0.10', body: '- Latest\n\n## Desktop app (macOS)\n\nDownload' },
        { tag_name: 'v1.0.5', draft: true, body: 'Draft' },
        { tag_name: 'v1.0.3', body: '- Third' }
      ], { headers: { Link: '<https://api.github.com/example?page=2>; rel="next"' } })
    }
    return Response.json([
      { tag_name: 'v1.0.2', body: '- Second' },
      { tag_name: 'v1.0.3', body: '- Third' },
      { tag_name: 'v1.0.1', body: 'Already installed' },
      { tag_name: 'nightly', body: 'Unversioned' }
    ])
  }) as typeof fetch
}
