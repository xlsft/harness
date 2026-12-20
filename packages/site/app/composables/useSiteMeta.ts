/**
 * Publish the same localized page information for search engines and link previews.
 * @param page Resolves the current static page independently of query strings and fragments.
 */
export function useSiteMeta(page: () => { title: string, description: string, path: string }) {
  const { language } = useLanguage()
  const metadata = computed(() => {
    const { title, description, path } = page()
    const url = new URL(path, 'https://harness.xlsft.com').href
    const schema = path === '/'
      ? { '@type': 'SoftwareApplication', name: 'Harness', applicationCategory: 'DeveloperApplication' }
      : { '@type': 'TechArticle', headline: title }
    return { title, description, url, schema }
  })

  useSeoMeta({
    title: () => metadata.value.title,
    description: () => metadata.value.description,
    ogTitle: () => metadata.value.title,
    ogDescription: () => metadata.value.description,
    ogUrl: () => metadata.value.url
  })
  useHead(() => ({
    link: [{ rel: 'canonical', href: metadata.value.url }],
    script: [{
      key: 'site-schema',
      type: 'application/ld+json',
      textContent: JSON.stringify({
        '@context': 'https://schema.org',
        ...metadata.value.schema,
        url: metadata.value.url,
        description: metadata.value.description,
        inLanguage: language.value
      })
    }]
  }))
}
