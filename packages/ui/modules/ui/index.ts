import { addComponentsDir, createResolver, defineNuxtModule } from 'nuxt/kit'

export default defineNuxtModule({
  meta: { name: 'harness-ui' },
  setup() {
    return addComponentsDir({
      path: createResolver(import.meta.url).resolve('./components'),
      prefix: 'Ui',
      pathPrefix: false,
      extensions: ['vue']
    })
  }
})
