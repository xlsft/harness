import { addImports, createResolver, defineNuxtModule } from 'nuxt/kit'

export default defineNuxtModule({
  meta: { name: 'locales' },
  setup() {
    const from = createResolver(import.meta.url).resolve('./runtime')
    addImports(['tt', 'currentLocale', 'availableLocales', 'chooseLocale'].map(name => ({ name, from })))
  }
})
