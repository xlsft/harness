export default defineNuxtConfig({
  compatibilityDate: '2026-06-30',
  modules: ['@nuxt/ui', '@pinia/nuxt', '@nuxt/eslint', './modules/locales'],
  css: ['@fontsource-variable/cascadia-code/index.css', '~/assets/css/theme.css'],
  devtools: { enabled: false },
  icon: { clientBundle: { scan: true, sizeLimitKb: 80 }, fetchTimeout: 10000 },
  ui: {
    fonts: false,
    colorMode: false,
    experimental: { componentDetection: true }
  },
  experimental: { payloadExtraction: false },
  hooks: {
    'build:manifest'(manifest) {
      for (const [id, chunk] of Object.entries(manifest)) {
        chunk.prefetch = false
        if (/home\/(Workspace|Models|Install|Teams)\.vue$/.test(id)) chunk.preload = false
      }
    }
  },
  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      link: [{ rel: 'icon', href: '/logo.svg' }]
    }
  }
})
