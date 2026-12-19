export default defineNuxtConfig({
  compatibilityDate: '2026-06-30',
  modules: ['@nuxt/ui', '@pinia/nuxt', '@nuxt/eslint', './modules/locales'],
  css: ['@fontsource-variable/cascadia-code/index.css', '~/assets/css/theme.css'],
  devtools: { enabled: false },
  ui: { fonts: false, colorMode: false },
  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      link: [{ rel: 'icon', href: '/logo.svg' }]
    }
  }
})
