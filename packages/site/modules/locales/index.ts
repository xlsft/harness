import { addImports, createResolver, defineNuxtModule } from 'nuxt/kit'

export default defineNuxtModule({
  setup() {
    addImports({ name: 'useLanguage', from: createResolver(import.meta.url).resolve('./runtime') })
  }
})
